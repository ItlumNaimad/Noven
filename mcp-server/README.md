# Noven Model Context Protocol (MCP) Server

Serwer MCP umożliwia asystentom sztucznej inteligencji (**Antigravity**, **Claude Desktop**, **Cursor**, **Kimi CLI**, **Freebuff**) bezpośrednie połączenie z Twoją instalacją aplikacji **Noven**.

Dzięki temu agent AI może:
- Tworzyć, czytać i aktualizować zadania na tablicy Kanban
- Planować i prowadzić sprinty Scrum
- Odczytywać oraz edytować notatki w aktywnym formacie **NovumText (.nvt)**
- Analizować graf powiązań wiedzy Obsidian-style
- Monitorować wskaźniki KPI i metryki wydajności w module **Pryzmat**
- Synchronizować dane z folderami chmurowymi (Dropbox, Google Drive) oraz tworzyć commity w **Git**

---

## Szybka instalacja

Uruchom automatyczny skrypt konfigurujący klientów AI:
```bash
cd mcp-server
node setup-clients.js
```

### Ręczna konfiguracja Claude Desktop (`claude_desktop_config.json`)
```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["C:/Users/naimad/Documents/Noven/mcp-server/index.js"]
    }
  }
}
```

### Ręczna konfiguracja Cursor (`~/.cursor/mcp.json`)
```json
{
  "mcpServers": {
    "noven": {
      "command": "node",
      "args": ["C:/Users/naimad/Documents/Noven/mcp-server/index.js"]
    }
  }
}
```

---

## Dostępne Narzędzia (Tools)

| Grupa | Narzędzie | Opis |
|---|---|---|
| **System** | `noven_get_status` | Status instancji aplikacji i liczba projektów |
| **Projekty** | `noven_list_projects` | Lista wszystkich projektów wraz z folderami Vault |
| | `noven_get_project` | Szczegółowe metadane projektu |
| | `noven_create_project` | Utworzenie nowego projektu z opcjonalnym folderem Vault |
| **Zadania** | `noven_list_columns` | Kolumny tablicy Kanban |
| | `noven_list_tasks` | Pobranie wszystkich zadań projektu |
| | `noven_create_task` | Utworzenie zadania (tytuł, opis, priorytet, termin, estymacja) |
| | `noven_update_task` | Modyfikacja zadania |
| | `noven_move_task` | Przeniesienie zadania między kolumnami (np. do Done) |
| | `noven_delete_task` | Usunięcie zadania |
| **Sprinty** | `noven_list_sprints` | Lista zaplanowanych i zakończonych sprintów |
| | `noven_get_active_sprint`| Aktywny sprint w projekcie |
| | `noven_create_sprint` | Zaplanowanie nowego sprintu |
| | `noven_start_sprint` | Uruchomienie sprintu |
| | `noven_end_sprint` | Zamknięcie sprintu i wyliczenie velocity |
| | `noven_assign_task_to_sprint` | Przypisanie zadania do sprintu |
| **Baza Wiedzy** | `noven_list_notes` | Lista notatek NovumText (.nvt) |
| | `noven_get_note` | Treść dokumentu .nvt |
| | `noven_create_note` | Utworzenie nowego dokumentu z calloutami i tagami @task{} |
| | `noven_update_note` | Aktualizacja dokumentu .nvt |
| | `noven_delete_note` | Usunięcie notatki |
| | `noven_get_graph` | Węzły i krawędzie grafu wiedzy |
| | `noven_parse_nvt` | Walidacja i renderowanie składni NovumText do HTML |
| **Analityka** | `noven_get_kpi_summary` | Metryki Pryzmat (completion rate, overdue, workload) |
| | `noven_get_burndown` | Wykres spalania sprintu |
| | `noven_get_velocity` | Historia prędkości zespołu |
| **Vault & Git** | `noven_vault_sync` | Pełna dwukierunkowa synchronizacja z folderem dyskowym |
| | `noven_git_status` | Status repozytorium Git w folderze projektu |
| | `noven_git_commit` | Automatyczny commit zmian w projekcie |
