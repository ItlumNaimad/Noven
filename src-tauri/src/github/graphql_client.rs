use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubProjectV2Info {
    pub id: String,
    pub number: i64,
    pub title: String,
    pub url: String,
    pub owner_login: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubProjectV2StatusOption {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubProjectV2StatusField {
    pub field_id: String,
    pub field_name: String,
    pub options: Vec<GitHubProjectV2StatusOption>,
}

pub struct GitHubGraphQLClient {
    client: reqwest::Client,
    endpoint: String,
}

impl GitHubGraphQLClient {
    pub fn new(token: &str) -> Result<Self, String> {
        let mut headers = HeaderMap::new();
        headers.insert(USER_AGENT, HeaderValue::from_static("Noven-Desktop-App/1.0"));
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {}", token))
                .map_err(|e| format!("Nieprawidłowy nagłówek autoryzacji: {}", e))?,
        );
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));

        let client = reqwest::Client::builder()
            .default_headers(headers)
            .timeout(Duration::from_secs(12))
            .build()
            .map_err(|e| format!("Błąd budowania klienta GraphQL: {}", e))?;

        Ok(Self {
            client,
            endpoint: "https://api.github.com/graphql".to_string(),
        })
    }

    /// Wykonuje zapytanie GraphQL, opcjonalnie dopuszczając częściowe dane mimo błędów uprawnień pod-pól
    async fn execute_raw(&self, query: &str, variables: serde_json::Value) -> Result<(serde_json::Value, Vec<String>), String> {
        let payload = serde_json::json!({
            "query": query,
            "variables": variables,
        });

        let resp = self
            .client
            .post(&self.endpoint)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Błąd połączenia GraphQL GitHub: {}", e))?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(format!("GitHub GraphQL error ({status}): {text}"));
        }

        let body: serde_json::Value = resp
            .json()
            .await
            .map_err(|e| format!("Błąd parsowania odpowiedzi GraphQL: {}", e))?;

        let error_msgs: Vec<String> = body
            .get("errors")
            .and_then(|e| e.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|e| e.get("message").and_then(|m| m.as_str()).map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        Ok((
            body.get("data").cloned().unwrap_or(serde_json::Value::Null),
            error_msgs,
        ))
    }

    /// Zamienia surowe (często wielokrotnie powtórzone) błędy GraphQL na zwięzły komunikat dla użytkownika
    pub(crate) fn format_graphql_errors(errors: &[String]) -> String {
        let mut unique: Vec<String> = Vec::new();
        for err in errors {
            let trimmed = err.trim();
            if !trimmed.is_empty() && !unique.iter().any(|existing| existing == trimmed) {
                unique.push(trimmed.to_string());
            }
        }

        if unique.is_empty() {
            return "Nieznany błąd API GitHub GraphQL.".to_string();
        }

        let joined_lower = unique.join(" ").to_lowercase();
        let is_scope_issue = joined_lower.contains("scope")
            || joined_lower.contains("resource not accessible");
        let mentions_project = joined_lower.contains("read:project")
            || joined_lower.contains("project");

        if is_scope_issue && mentions_project {
            return "Brak uprawnienia „project” w aktywnym tokenie GitHub. Odśwież sesję przez „gh auth refresh -s project” lub użyj Tokena PAT z dostępem do Projects.".to_string();
        }

        if is_scope_issue {
            return "Aktywny token GitHub nie ma wymaganych uprawnień (scopes) dla tej operacji.".to_string();
        }

        let mut summary = unique.into_iter().take(2).collect::<Vec<_>>().join("; ");
        if summary.chars().count() > 240 {
            summary = summary.chars().take(237).collect::<String>() + "...";
        }
        format!("GitHub GraphQL: {}", summary)
    }

    async fn execute(&self, query: &str, variables: serde_json::Value) -> Result<serde_json::Value, String> {
        let (data, error_msgs) = self.execute_raw(query, variables).await?;
        if !error_msgs.is_empty() {
            return Err(Self::format_graphql_errors(&error_msgs));
        }
        Ok(data)
    }

    fn parse_project_v2_nodes(nodes: &[serde_json::Value], owner_login: &str, out: &mut Vec<GitHubProjectV2Info>, seen_ids: &mut HashSet<String>) {
        for node in nodes {
            if let (Some(id), Some(number), Some(title), Some(url)) = (
                node.get("id").and_then(|v| v.as_str()),
                node.get("number").and_then(|v| v.as_i64()),
                node.get("title").and_then(|v| v.as_str()),
                node.get("url").and_then(|v| v.as_str()),
            ) {
                if seen_ids.insert(id.to_string()) {
                    out.push(GitHubProjectV2Info {
                        id: id.to_string(),
                        number,
                        title: title.to_string(),
                        url: url.to_string(),
                        owner_login: owner_login.to_string(),
                    });
                }
            }
        }
    }

    /// Pobiera listę projektów Projects v2 użytkownika i (opcjonalnie) jego organizacji
    pub async fn list_projects_v2(&self) -> Result<Vec<GitHubProjectV2Info>, String> {
        let viewer_query = r#"
            query {
              viewer {
                login
                projectsV2(first: 30, orderBy: {field: UPDATED_AT, direction: DESC}) {
                  nodes {
                    id
                    number
                    title
                    url
                  }
                }
              }
            }
        "#;

        let (viewer_data, viewer_errors) = self.execute_raw(viewer_query, serde_json::json!({})).await?;
        let mut projects = Vec::new();
        let mut seen_ids = HashSet::new();

        let has_viewer_nodes = viewer_data
            .pointer("/viewer/projectsV2/nodes")
            .and_then(|n| n.as_array())
            .is_some();

        if !has_viewer_nodes && !viewer_errors.is_empty() {
            return Err(Self::format_graphql_errors(&viewer_errors));
        }

        if let Some(viewer) = viewer_data.get("viewer") {
            let viewer_login = viewer
                .get("login")
                .and_then(|v| v.as_str())
                .unwrap_or("viewer");
            if let Some(nodes) = viewer.pointer("/projectsV2/nodes").and_then(|n| n.as_array()) {
                Self::parse_project_v2_nodes(nodes, viewer_login, &mut projects, &mut seen_ids);
            }
        }

        // Osobne, best-effort zapytanie o projekty organizacji (brak `read:org` nie psuje listy projektów użytkownika)
        let org_query = r#"
            query {
              viewer {
                organizations(first: 15) {
                  nodes {
                    login
                    projectsV2(first: 15, orderBy: {field: UPDATED_AT, direction: DESC}) {
                      nodes {
                        id
                        number
                        title
                        url
                      }
                    }
                  }
                }
              }
            }
        "#;

        if let Ok((org_data, _)) = self.execute_raw(org_query, serde_json::json!({})).await {
            if let Some(orgs) = org_data.pointer("/viewer/organizations/nodes").and_then(|o| o.as_array()) {
                for org in orgs {
                    let org_login = org
                        .get("login")
                        .and_then(|v| v.as_str())
                        .unwrap_or("org");
                    if let Some(nodes) = org.pointer("/projectsV2/nodes").and_then(|n| n.as_array()) {
                        Self::parse_project_v2_nodes(nodes, org_login, &mut projects, &mut seen_ids);
                    }
                }
            }
        }

        Ok(projects)
    }

    /// Pobiera mapę numer Issue -> (project_v2_item_id, Option<status_option_id>) z tablicy Project v2
    pub async fn get_project_items_statuses(
        &self,
        project_node_id: &str,
        status_field_name: &str,
    ) -> Result<HashMap<i64, (String, Option<String>)>, String> {
        let query = r#"
            query($projectId: ID!, $fieldName: String!, $cursor: String) {
              node(id: $projectId) {
                ... on ProjectV2 {
                  items(first: 100, after: $cursor) {
                    pageInfo {
                      hasNextPage
                      endCursor
                    }
                    nodes {
                      id
                      fieldValueByName(name: $fieldName) {
                        ... on ProjectV2ItemFieldSingleSelectValue {
                          optionId
                        }
                      }
                      content {
                        ... on Issue {
                          number
                        }
                      }
                    }
                  }
                }
              }
            }
        "#;

        let mut map = HashMap::new();
        let mut cursor: Option<String> = None;

        for _page in 0..5 {
            let data = self
                .execute(
                    query,
                    serde_json::json!({
                        "projectId": project_node_id,
                        "fieldName": status_field_name,
                        "cursor": cursor,
                    }),
                )
                .await?;

            if let Some(nodes) = data.pointer("/node/items/nodes").and_then(|n| n.as_array()) {
                for item in nodes {
                    let item_id = item.get("id").and_then(|v| v.as_str()).map(|s| s.to_string());
                    let issue_num = item.pointer("/content/number").and_then(|v| v.as_i64());
                    let option_id = item
                        .pointer("/fieldValueByName/optionId")
                        .and_then(|v| v.as_str())
                        .map(|s| s.to_string());

                    if let (Some(iid), Some(num)) = (item_id, issue_num) {
                        map.insert(num, (iid, option_id));
                    }
                }
            }

            let has_next = data
                .pointer("/node/items/pageInfo/hasNextPage")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            if !has_next {
                break;
            }
            cursor = data
                .pointer("/node/items/pageInfo/endCursor")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            if cursor.is_none() {
                break;
            }
        }

        Ok(map)
    }

    /// Pobiera definicję kolumn Status (SingleSelect) z wybranego Project v2
    pub async fn get_status_field(&self, project_node_id: &str) -> Result<Option<GitHubProjectV2StatusField>, String> {
        let query = r#"
            query($projectId: ID!) {
              node(id: $projectId) {
                ... on ProjectV2 {
                  fields(first: 25) {
                    nodes {
                      ... on ProjectV2SingleSelectField {
                        id
                        name
                        options {
                          id
                          name
                        }
                      }
                    }
                  }
                }
              }
            }
        "#;

        let data = self
            .execute(query, serde_json::json!({ "projectId": project_node_id }))
            .await?;

        if let Some(fields) = data.pointer("/node/fields/nodes").and_then(|n| n.as_array()) {
            // Preferuj pole "Status", albo pierwsze pole SingleSelect z opcjami
            let mut fallback: Option<GitHubProjectV2StatusField> = None;
            for f in fields {
                if let (Some(fid), Some(fname), Some(opts)) = (
                    f.get("id").and_then(|v| v.as_str()),
                    f.get("name").and_then(|v| v.as_str()),
                    f.get("options").and_then(|v| v.as_array()),
                ) {
                    let parsed_opts: Vec<GitHubProjectV2StatusOption> = opts
                        .iter()
                        .filter_map(|o| {
                            Some(GitHubProjectV2StatusOption {
                                id: o.get("id")?.as_str()?.to_string(),
                                name: o.get("name")?.as_str()?.to_string(),
                            })
                        })
                        .collect();

                    let info = GitHubProjectV2StatusField {
                        field_id: fid.to_string(),
                        field_name: fname.to_string(),
                        options: parsed_opts,
                    };

                    if fname.eq_ignore_ascii_case("Status") {
                        return Ok(Some(info));
                    }
                    if fallback.is_none() {
                        fallback = Some(info);
                    }
                }
            }
            return Ok(fallback);
        }

        Ok(None)
    }

    /// Dodaje Issue do tablicy Project v2 (idempotentnie) i ustawia opcję pola Status
    pub async fn sync_item_status(
        &self,
        project_node_id: &str,
        content_node_id: &str,
        existing_item_id: Option<&str>,
        status_field_id: &str,
        option_id: &str,
    ) -> Result<String, String> {
        let item_id = if let Some(eid) = existing_item_id.filter(|s| !s.is_empty()) {
            eid.to_string()
        } else {
            let add_mutation = r#"
                mutation($projectId: ID!, $contentId: ID!) {
                  addProjectV2ItemById(input: {projectId: $projectId, contentId: $contentId}) {
                    item {
                      id
                    }
                  }
                }
            "#;
            let res = self
                .execute(
                    add_mutation,
                    serde_json::json!({
                        "projectId": project_node_id,
                        "contentId": content_node_id,
                    }),
                )
                .await?;
            res.pointer("/addProjectV2ItemById/item/id")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string())
                .ok_or_else(|| "Nie udało się dodać Issue do tablicy GitHub Project v2".to_string())?
        };

        let update_mutation = r#"
            mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
              updateProjectV2ItemFieldValue(input: {
                projectId: $projectId,
                itemId: $itemId,
                fieldId: $fieldId,
                value: { singleSelectOptionId: $optionId }
              }) {
                projectV2Item {
                  id
                }
              }
            }
        "#;

        self.execute(
            update_mutation,
            serde_json::json!({
                "projectId": project_node_id,
                "itemId": item_id,
                "fieldId": status_field_id,
                "optionId": option_id,
            }),
        )
        .await?;

        Ok(item_id)
    }
}

#[cfg(test)]
mod tests {
    use super::GitHubGraphQLClient;

    #[test]
    fn format_graphql_errors_collapses_repetitive_project_scope_messages() {
        let raw_errors = vec![
            "Your token has not been granted the required scopes to execute this query. The 'id' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'read:org', 'repo', 'workflow'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.".to_string(),
            "Your token has not been granted the required scopes to execute this query. The 'number' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'read:org', 'repo', 'workflow'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.".to_string(),
            "Your token has not been granted the required scopes to execute this query. The 'title' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'read:org', 'repo', 'workflow'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.".to_string(),
            "Your token has not been granted the required scopes to execute this query. The 'url' field requires one of the following scopes: ['read:project'], but your token has only been granted the: ['gist', 'read:org', 'repo', 'workflow'] scopes. Please modify your token's scopes at: https://github.com/settings/tokens.".to_string(),
        ];

        let formatted = GitHubGraphQLClient::format_graphql_errors(&raw_errors);
        assert!(formatted.contains("Brak uprawnienia"));
        assert!(formatted.contains("gh auth refresh -s project"));
        assert!(!formatted.contains("The 'id' field requires"));
        assert!(!formatted.contains("Please modify your token's scopes"));
    }

    #[test]
    fn format_graphql_errors_deduplicates_other_errors() {
        let raw_errors = vec![
            "API rate limit exceeded".to_string(),
            "API rate limit exceeded".to_string(),
            "Could not resolve to a node".to_string(),
        ];

        let formatted = GitHubGraphQLClient::format_graphql_errors(&raw_errors);
        assert_eq!(formatted, "GitHub GraphQL: API rate limit exceeded; Could not resolve to a node");
    }
}
