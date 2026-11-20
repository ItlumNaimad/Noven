use reqwest::header::{HeaderMap, HeaderValue, ACCEPT, AUTHORIZATION, USER_AGENT};
use serde::{Deserialize, Serialize};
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

    async fn execute(&self, query: &str, variables: serde_json::Value) -> Result<serde_json::Value, String> {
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

        if let Some(errors) = body.get("errors").and_then(|e| e.as_array()) {
            if !errors.is_empty() {
                let msgs: Vec<String> = errors
                    .iter()
                    .filter_map(|e| e.get("message").and_then(|m| m.as_str()).map(|s| s.to_string()))
                    .collect();
                if !msgs.is_empty() {
                    return Err(format!("GitHub GraphQL błąd: {}", msgs.join("; ")));
                }
            }
        }

        Ok(body.get("data").cloned().unwrap_or(serde_json::Value::Null))
    }

    /// Pobiera listę projektów Projects v2 użytkownika i jego organizacji
    pub async fn list_projects_v2(&self) -> Result<Vec<GitHubProjectV2Info>, String> {
        let query = r#"
            query {
              viewer {
                login
                projectsV2(first: 20, orderBy: {field: UPDATED_AT, direction: DESC}) {
                  nodes {
                    id
                    number
                    title
                    url
                  }
                }
                organizations(first: 10) {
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

        let data = self.execute(query, serde_json::json!({})).await?;
        let mut projects = Vec::new();

        if let Some(viewer) = data.get("viewer") {
            let viewer_login = viewer
                .get("login")
                .and_then(|v| v.as_str())
                .unwrap_or("viewer")
                .to_string();

            if let Some(nodes) = viewer.pointer("/projectsV2/nodes").and_then(|n| n.as_array()) {
                for node in nodes {
                    if let (Some(id), Some(number), Some(title), Some(url)) = (
                        node.get("id").and_then(|v| v.as_str()),
                        node.get("number").and_then(|v| v.as_i64()),
                        node.get("title").and_then(|v| v.as_str()),
                        node.get("url").and_then(|v| v.as_str()),
                    ) {
                        projects.push(GitHubProjectV2Info {
                            id: id.to_string(),
                            number,
                            title: title.to_string(),
                            url: url.to_string(),
                            owner_login: viewer_login.clone(),
                        });
                    }
                }
            }

            if let Some(orgs) = viewer.pointer("/organizations/nodes").and_then(|o| o.as_array()) {
                for org in orgs {
                    let org_login = org
                        .get("login")
                        .and_then(|v| v.as_str())
                        .unwrap_or("org")
                        .to_string();
                    if let Some(nodes) = org.pointer("/projectsV2/nodes").and_then(|n| n.as_array()) {
                        for node in nodes {
                            if let (Some(id), Some(number), Some(title), Some(url)) = (
                                node.get("id").and_then(|v| v.as_str()),
                                node.get("number").and_then(|v| v.as_i64()),
                                node.get("title").and_then(|v| v.as_str()),
                                node.get("url").and_then(|v| v.as_str()),
                            ) {
                                projects.push(GitHubProjectV2Info {
                                    id: id.to_string(),
                                    number,
                                    title: title.to_string(),
                                    url: url.to_string(),
                                    owner_login: org_login.clone(),
                                });
                            }
                        }
                    }
                }
            }
        }

        Ok(projects)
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
