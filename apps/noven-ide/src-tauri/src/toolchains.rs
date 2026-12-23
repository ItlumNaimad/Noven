use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

const PROBE_TIMEOUT: Duration = Duration::from_millis(1500);
const CMAKE_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Tier1PackDefinition {
    pub id: String,
    pub name: String,
    pub display_name: String,
    pub languages: Vec<String>,
    pub file_extensions: Vec<String>,
    pub lsp_transport: String,
    pub dap_transport: String,
    pub required_tools: Vec<String>,
    pub optional_tools: Vec<String>,
    pub starter_template_id: String,
    pub starter_nvt_doc: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ToolchainProbeResult {
    pub tool: String,
    pub installed: bool,
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Tier1PackReadiness {
    Ready,
    Partial,
    Missing,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct Tier1PackStatus {
    pub pack: Tier1PackDefinition,
    pub readiness: Tier1PackReadiness,
    pub detected_count: usize,
    pub total_tools: usize,
    pub tools: Vec<ToolchainProbeResult>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct CmakeCompileCommandsResult {
    pub ok: bool,
    pub command_line: String,
    pub args: Vec<String>,
    pub compile_commands_path: String,
    #[serde(default)]
    pub stdout: String,
    #[serde(default)]
    pub stderr: String,
    #[serde(default)]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ScaffoldStarterResult {
    pub template_id: String,
    pub project_name: String,
    pub target_dir: String,
    pub nvt_doc_path: String,
    pub files_created: Vec<String>,
}

pub fn tier1_pack_registry() -> Vec<Tier1PackDefinition> {
    vec![
        Tier1PackDefinition {
            id: "godot-csharp".to_string(),
            name: "noven.pack.godot-csharp".to_string(),
            display_name: "Godot / C#".to_string(),
            languages: vec!["C#".to_string(), "GDScript".to_string(), ".tscn".to_string()],
            file_extensions: vec!["cs".to_string(), "gd".to_string(), "tscn".to_string(), "godot".to_string()],
            lsp_transport: "tcp://127.0.0.1:6005".to_string(),
            dap_transport: "tcp://127.0.0.1:6006 / netcoredbg".to_string(),
            required_tools: vec!["dotnet".to_string(), "godot".to_string()],
            optional_tools: vec!["netcoredbg".to_string()],
            starter_template_id: "godot-csharp-starter".to_string(),
            starter_nvt_doc: "00-Architektura-Gry.nvt".to_string(),
        },
        Tier1PackDefinition {
            id: "cpp-cmake".to_string(),
            name: "noven.pack.cpp-cmake".to_string(),
            display_name: "C/C++ CMake".to_string(),
            languages: vec!["C/C++23".to_string(), "CMake".to_string(), "Ninja".to_string()],
            file_extensions: vec!["c".to_string(), "cpp".to_string(), "hpp".to_string(), "h".to_string(), "cmake".to_string()],
            lsp_transport: "stdio: clangd".to_string(),
            dap_transport: "stdio: lldb-dap".to_string(),
            required_tools: vec!["cmake".to_string(), "ninja".to_string(), "clangd".to_string()],
            optional_tools: vec!["lldb-dap".to_string()],
            starter_template_id: "cpp20-cmake-starter".to_string(),
            starter_nvt_doc: "00-Specyfikacja-Native.nvt".to_string(),
        },
        Tier1PackDefinition {
            id: "go-devops".to_string(),
            name: "noven.pack.go-devops".to_string(),
            display_name: "Go / DevOps".to_string(),
            languages: vec!["Go".to_string(), "YAML".to_string(), "Dockerfile".to_string(), "SQLite".to_string()],
            file_extensions: vec!["go".to_string(), "yml".to_string(), "yaml".to_string(), "dockerfile".to_string(), "sql".to_string()],
            lsp_transport: "stdio: gopls".to_string(),
            dap_transport: "stdio: dlv dap".to_string(),
            required_tools: vec!["go".to_string(), "gopls".to_string()],
            optional_tools: vec!["dlv".to_string(), "docker".to_string()],
            starter_template_id: "go-service-devops-starter".to_string(),
            starter_nvt_doc: "00-Runbook-Serwisu.nvt".to_string(),
        },
    ]
}

fn tool_candidate_names(tool: &str) -> Vec<String> {
    if cfg!(windows) {
        match tool {
            "godot" => vec!["godot.exe".into(), "godot4.exe".into(), "Godot_v4.exe".into()],
            _ => vec![format!("{tool}.exe"), format!("{tool}.cmd"), format!("{tool}.bat")],
        }
    } else {
        match tool {
            "godot" => vec!["godot".into(), "godot4".into()],
            _ => vec![tool.to_string()],
        }
    }
}

fn standard_extra_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if cfg!(windows) {
        if let Some(home) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
            dirs.push(home.join("go").join("bin"));
            dirs.push(home.join(".dotnet").join("tools"));
            dirs.push(home.join("scoop").join("shims"));
            dirs.push(home.join("AppData").join("Local").join("Programs").join("Godot"));
        }
        if let Some(pf) = std::env::var_os("ProgramFiles").map(PathBuf::from) {
            dirs.push(pf.join("dotnet"));
            dirs.push(pf.join("CMake").join("bin"));
            dirs.push(pf.join("Go").join("bin"));
            dirs.push(pf.join("LLVM").join("bin"));
            dirs.push(pf.join("Docker").join("Docker").join("resources").join("bin"));
            dirs.push(pf.join("Godot"));
        }
    } else {
        if let Some(home) = std::env::var_os("HOME").map(PathBuf::from) {
            dirs.push(home.join("go").join("bin"));
            dirs.push(home.join(".dotnet").join("tools"));
        }
        dirs.push(PathBuf::from("/usr/local/go/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
        dirs.push(PathBuf::from("/usr/bin"));
    }
    dirs
}

pub fn find_tool_binary(tool: &str) -> Option<PathBuf> {
    let names = tool_candidate_names(tool);
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in &names {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    for dir in standard_extra_dirs() {
        for name in &names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn configure_hidden_command(cmd: &mut Command) {
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    {
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
}

fn run_command_with_timeout(
    mut cmd: Command,
    timeout: Duration,
) -> Result<(bool, String, String), String> {
    configure_hidden_command(&mut cmd);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let start = Instant::now();

    loop {
        match child.try_wait() {
            Ok(Some(_status)) => {
                let output = child.wait_with_output().map_err(|e| e.to_string())?;
                let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
                let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
                return Ok((output.status.success(), stdout, stderr));
            }
            Ok(None) => {
                if start.elapsed() >= timeout {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(format!("Command timed out after {}ms", timeout.as_millis()));
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(e) => {
                let _ = child.kill();
                return Err(e.to_string());
            }
        }
    }
}

pub fn parse_tool_version_line(raw: &str) -> Option<String> {
    let line = raw
        .lines()
        .map(str::trim)
        .find(|l| !l.is_empty())?;
    let truncated = if line.len() > 80 {
        format!("{}...", &line[..77])
    } else {
        line.to_string()
    };
    Some(truncated)
}

fn version_args_for_tool(tool: &str) -> &'static [&'static str] {
    match tool {
        "go" => &["version"],
        "gopls" => &["version"],
        "dlv" => &["version"],
        "docker" => &["--version"],
        _ => &["--version"],
    }
}

pub fn probe_tool(tool: &str) -> ToolchainProbeResult {
    let Some(path) = find_tool_binary(tool) else {
        return ToolchainProbeResult {
            tool: tool.to_string(),
            installed: false,
            path: None,
            version: None,
        };
    };

    let mut cmd = Command::new(&path);
    cmd.args(version_args_for_tool(tool));
    let version = match run_command_with_timeout(cmd, PROBE_TIMEOUT) {
        Ok((_ok, stdout, stderr)) => {
            parse_tool_version_line(&stdout).or_else(|| parse_tool_version_line(&stderr))
        }
        Err(_) => None,
    };

    ToolchainProbeResult {
        tool: tool.to_string(),
        installed: true,
        path: Some(path.to_string_lossy().replace('\\', "/")),
        version,
    }
}

pub fn compute_pack_readiness(
    required_tools: &[String],
    probes: &[ToolchainProbeResult],
) -> Tier1PackReadiness {
    let required_total = required_tools.len();
    if required_total == 0 {
        return Tier1PackReadiness::Ready;
    }
    let required_found = required_tools
        .iter()
        .filter(|req| probes.iter().any(|p| &p.tool == *req && p.installed))
        .count();
    let any_found = probes.iter().any(|p| p.installed);

    if required_found == required_total {
        Tier1PackReadiness::Ready
    } else if any_found {
        Tier1PackReadiness::Partial
    } else {
        Tier1PackReadiness::Missing
    }
}

pub fn detect_tier1_toolchains_impl() -> Vec<Tier1PackStatus> {
    let registry = tier1_pack_registry();
    let mut cache: std::collections::HashMap<String, ToolchainProbeResult> =
        std::collections::HashMap::new();

    registry
        .into_iter()
        .map(|pack| {
            let mut all_names: Vec<String> = pack.required_tools.clone();
            all_names.extend(pack.optional_tools.clone());

            let tools: Vec<ToolchainProbeResult> = all_names
                .iter()
                .map(|name| {
                    cache
                        .entry(name.clone())
                        .or_insert_with(|| probe_tool(name))
                        .clone()
                })
                .collect();

            let detected_count = tools.iter().filter(|t| t.installed).count();
            let total_tools = tools.len();
            let readiness = compute_pack_readiness(&pack.required_tools, &tools);

            Tier1PackStatus {
                pack,
                readiness,
                detected_count,
                total_tools,
                tools,
            }
        })
        .collect()
}

pub fn build_cmake_compile_commands_args(
    project_dir: &str,
    build_dir: Option<&str>,
    generator: Option<&str>,
) -> (Vec<String>, String) {
    let resolved_build = build_dir
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| Path::new(project_dir).join("build"));

    let mut args = vec![
        "-S".to_string(),
        project_dir.to_string(),
        "-B".to_string(),
        resolved_build.to_string_lossy().replace('\\', "/"),
        "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON".to_string(),
    ];

    if let Some(gen) = generator.map(str::trim).filter(|s| !s.is_empty()) {
        args.push("-G".to_string());
        args.push(gen.to_string());
    }

    let cc_path = resolved_build
        .join("compile_commands.json")
        .to_string_lossy()
        .replace('\\', "/");

    (args, cc_path)
}

pub fn generate_cmake_compile_commands_impl(
    project_dir: &str,
    build_dir: Option<&str>,
    generator: Option<&str>,
) -> CmakeCompileCommandsResult {
    let trimmed = project_dir.trim();
    let inferred_gen = generator.or_else(|| {
        if find_tool_binary("ninja").is_some() {
            Some("Ninja")
        } else {
            None
        }
    });
    let (args, cc_path) = build_cmake_compile_commands_args(trimmed, build_dir, inferred_gen);
    let command_line = format!("cmake {}", args.join(" "));

    if trimmed.is_empty() || !Path::new(trimmed).join("CMakeLists.txt").is_file() {
        return CmakeCompileCommandsResult {
            ok: false,
            command_line,
            args,
            compile_commands_path: cc_path,
            stdout: String::new(),
            stderr: String::new(),
            error: Some(format!("CMakeLists.txt not found in '{trimmed}'")),
        };
    }

    let Some(cmake_bin) = find_tool_binary("cmake") else {
        return CmakeCompileCommandsResult {
            ok: false,
            command_line,
            args,
            compile_commands_path: cc_path,
            stdout: String::new(),
            stderr: String::new(),
            error: Some("cmake executable not found on PATH".to_string()),
        };
    };

    let mut cmd = Command::new(cmake_bin);
    cmd.args(&args);

    match run_command_with_timeout(cmd, CMAKE_TIMEOUT) {
        Ok((ok, stdout, stderr)) => CmakeCompileCommandsResult {
            ok,
            command_line,
            args,
            compile_commands_path: cc_path,
            stdout,
            stderr,
            error: if ok {
                None
            } else {
                Some("cmake exited with non-zero status".to_string())
            },
        },
        Err(err) => CmakeCompileCommandsResult {
            ok: false,
            command_line,
            args,
            compile_commands_path: cc_path,
            stdout: String::new(),
            stderr: String::new(),
            error: Some(err),
        },
    }
}

fn sanitize_project_name(name: Option<&str>, fallback: &str) -> String {
    let raw = name.map(str::trim).filter(|s| !s.is_empty()).unwrap_or(fallback);
    let cleaned: String = raw
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_' || *c == ' ')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

pub fn scaffold_tier1_starter_impl(
    template_id: &str,
    target_dir: &str,
    project_name: Option<&str>,
) -> Result<ScaffoldStarterResult, String> {
    let trimmed_dir = target_dir.trim();
    if trimmed_dir.is_empty() {
        return Err("Target directory cannot be empty".to_string());
    }
    let root = PathBuf::from(trimmed_dir);

    let (proj_name, nvt_filename, files): (String, &'static str, Vec<(&str, String)>) =
        match template_id.trim() {
            "godot-csharp-starter" => {
                let name = sanitize_project_name(project_name, "GodotCSharpStarter");
                let safe_id = name.replace(' ', "");
                (
                    name.clone(),
                    "00-Architektura-Gry.nvt",
                    vec![
                        (
                            "project.godot",
                            format!(
                                "; Engine configuration file.\nconfig_version=5\n\n[application]\nconfig/name=\"{name}\"\n\n[dotnet]\nproject/assembly_name=\"{safe_id}\"\n"
                            ),
                        ),
                        (
                            "Main.cs",
                            format!(
                                "using Godot;\n\nnamespace {safe_id};\n\npublic partial class Main : Node\n{{\n    public override void _Ready()\n    {{\n        GD.Print(\"Hello from {name}\");\n    }}\n}}\n"
                            ),
                        ),
                        (
                            "00-Architektura-Gry.nvt",
                            format!(
                                "# Architektura Gry — {name}\n\nnote{{info}}\nSzablon startowy Godot 4 + C# (LSP :6005, DAP :6006).\nnote{{end}}\n\n+[ ] Skonfigurować scenę startową `Main.tscn`\n+[ ] Zweryfikować połączenie Godot DAP (`127.0.0.1:6006`)\n"
                            ),
                        ),
                    ],
                )
            }
            "cpp20-cmake-starter" => {
                let name = sanitize_project_name(project_name, "Cpp20NativeStarter");
                let target = name.to_ascii_lowercase().replace(' ', "_");
                (
                    name.clone(),
                    "00-Specyfikacja-Native.nvt",
                    vec![
                        (
                            "CMakeLists.txt",
                            format!(
                                "cmake_minimum_required(VERSION 3.24)\nproject({target} LANGUAGES CXX)\nset(CMAKE_CXX_STANDARD 20)\nset(CMAKE_EXPORT_COMPILE_COMMANDS ON)\n\nadd_executable({target} src/main.cpp)\n"
                            ),
                        ),
                        (
                            "CMakePresets.json",
                            "{\n  \"version\": 3,\n  \"configurePresets\": [\n    {\n      \"name\": \"dev-ninja\",\n      \"generator\": \"Ninja\",\n      \"binaryDir\": \"${sourceDir}/build\",\n      \"cacheVariables\": {\n        \"CMAKE_EXPORT_COMPILE_COMMANDS\": \"ON\"\n      }\n    }\n  ]\n}\n".to_string(),
                        ),
                        (
                            "src/main.cpp",
                            format!(
                                "#include <iostream>\n\nint main() {{\n    std::cout << \"Hello from {name}\" << std::endl;\n    return 0;\n}}\n"
                            ),
                        ),
                        (
                            "00-Specyfikacja-Native.nvt",
                            format!(
                                "# Specyfikacja Native — {name}\n\nnote{{info}}\nProjekt C++20 + CMake + Ninja (`clangd` + `lldb-dap`).\nnote{{end}}\n\n+[ ] Wygenerować `compile_commands.json` dla `clangd`\n+[ ] Uruchomić pierwszą sesję debugowania `lldb-dap`\n"
                            ),
                        ),
                    ],
                )
            }
            "go-service-devops-starter" => {
                let name = sanitize_project_name(project_name, "go-service-starter");
                let module = name.to_ascii_lowercase().replace(' ', "-");
                (
                    name.clone(),
                    "00-Runbook-Serwisu.nvt",
                    vec![
                        (
                            "go.mod",
                            format!("module example.com/{module}\n\ngo 1.22\n"),
                        ),
                        (
                            "cmd/server/main.go",
                            format!(
                                "package main\n\nimport (\n\t\"fmt\"\n\t\"net/http\"\n)\n\nfunc main() {{\n\thttp.HandleFunc(\"/health\", func(w http.ResponseWriter, r *http.Request) {{\n\t\tfmt.Fprintln(w, \"ok\")\n\t}})\n\tfmt.Println(\"Starting {name} on :8080\")\n\t_ = http.ListenAndServe(\":8080\", nil)\n}}\n"
                            ),
                        ),
                        (
                            "Dockerfile",
                            "FROM golang:1.22-alpine AS build\nWORKDIR /app\nCOPY . .\nRUN go build -o /server ./cmd/server\n\nFROM alpine:3.20\nCOPY --from=build /server /server\nEXPOSE 8080\nCMD [\"/server\"]\n".to_string(),
                        ),
                        (
                            "docker-compose.yml",
                            format!(
                                "services:\n  {module}:\n    build: .\n    ports:\n      - \"8080:8080\"\n"
                            ),
                        ),
                        (
                            "00-Runbook-Serwisu.nvt",
                            format!(
                                "# Runbook Serwisu — {name}\n\nnote{{info}}\nSerwis Go z `gopls`, `dlv dap` oraz konfiguracją kontenera Docker.\nnote{{end}}\n\n+[ ] Sprawdzić endpoint `/health`\n+[ ] Uruchomić profil debugowania `dlv dap`\n"
                            ),
                        ),
                    ],
                )
            }
            other => return Err(format!("Unknown Tier-1 starter template: '{other}'")),
        };

    let mut files_created = Vec::with_capacity(files.len());
    for (rel, content) in files {
        let full_path = root.join(rel);
        if let Some(parent) = full_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create directory {}: {e}", parent.display()))?;
        }
        fs::write(&full_path, content)
            .map_err(|e| format!("Failed to write {}: {e}", full_path.display()))?;
        files_created.push(full_path.to_string_lossy().replace('\\', "/"));
    }

    let nvt_doc_path = root
        .join(nvt_filename)
        .to_string_lossy()
        .replace('\\', "/");

    Ok(ScaffoldStarterResult {
        template_id: template_id.to_string(),
        project_name: proj_name,
        target_dir: root.to_string_lossy().replace('\\', "/"),
        nvt_doc_path,
        files_created,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_tier1_pack_registry_has_three_packs() {
        let packs = tier1_pack_registry();
        assert_eq!(packs.len(), 3);
        let ids: Vec<&str> = packs.iter().map(|p| p.id.as_str()).collect();
        assert_eq!(ids, vec!["godot-csharp", "cpp-cmake", "go-devops"]);
        assert_eq!(packs[0].starter_nvt_doc, "00-Architektura-Gry.nvt");
        assert_eq!(packs[1].starter_nvt_doc, "00-Specyfikacja-Native.nvt");
        assert_eq!(packs[2].starter_nvt_doc, "00-Runbook-Serwisu.nvt");
    }

    #[test]
    fn test_parse_tool_version_and_readiness() {
        assert_eq!(
            parse_tool_version_line("\n  cmake version 3.29.2  \nextra"),
            Some("cmake version 3.29.2".to_string())
        );

        let req = vec!["cmake".to_string(), "clangd".to_string()];
        let all_ok = vec![
            ToolchainProbeResult {
                tool: "cmake".into(),
                installed: true,
                path: Some("cmake".into()),
                version: None,
            },
            ToolchainProbeResult {
                tool: "clangd".into(),
                installed: true,
                path: Some("clangd".into()),
                version: None,
            },
        ];
        assert_eq!(compute_pack_readiness(&req, &all_ok), Tier1PackReadiness::Ready);

        let partial = vec![all_ok[0].clone(), ToolchainProbeResult {
            tool: "clangd".into(),
            installed: false,
            path: None,
            version: None,
        }];
        assert_eq!(compute_pack_readiness(&req, &partial), Tier1PackReadiness::Partial);

        let none = vec![ToolchainProbeResult {
            tool: "cmake".into(),
            installed: false,
            path: None,
            version: None,
        }];
        assert_eq!(compute_pack_readiness(&req, &none), Tier1PackReadiness::Missing);
    }

    #[test]
    fn test_build_cmake_compile_commands_args() {
        let (args, cc_path) =
            build_cmake_compile_commands_args("C:/Proj/Native", Some("C:/Proj/Native/out"), Some("Ninja"));
        assert_eq!(
            args,
            vec![
                "-S",
                "C:/Proj/Native",
                "-B",
                "C:/Proj/Native/out",
                "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON",
                "-G",
                "Ninja"
            ]
        );
        assert_eq!(cc_path, "C:/Proj/Native/out/compile_commands.json");

        let missing = generate_cmake_compile_commands_impl("C:/nonexistent_noven_cmake_dir", None, None);
        assert!(!missing.ok);
        assert!(missing.error.unwrap().contains("CMakeLists.txt"));
    }

    #[test]
    fn test_scaffold_all_three_tier1_starters() {
        let base = std::env::temp_dir().join(format!("noven_tier1_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);

        let cases = [
            ("godot-csharp-starter", "00-Architektura-Gry.nvt", "Main.cs"),
            ("cpp20-cmake-starter", "00-Specyfikacja-Native.nvt", "CMakeLists.txt"),
            ("go-service-devops-starter", "00-Runbook-Serwisu.nvt", "go.mod"),
        ];

        for (tpl, doc, sentinel) in cases {
            let dir = base.join(tpl);
            let res = scaffold_tier1_starter_impl(tpl, &dir.to_string_lossy(), Some("DemoProj")).unwrap();
            assert_eq!(res.template_id, tpl);
            assert!(Path::new(&res.nvt_doc_path).is_file());
            assert!(res.nvt_doc_path.ends_with(doc));
            assert!(dir.join(sentinel).is_file());
        }

        let err = scaffold_tier1_starter_impl("unknown-tpl", &base.to_string_lossy(), None);
        assert!(err.is_err());

        let _ = fs::remove_dir_all(&base);
    }
}
