# Baseline and remediation checklist · 5 December 2026

Clean main at 82e3f40. React/Vite pages call Express via axios and fetch. Gemini output passes through parallel Arena and legacy service paths. MongoDB stores document metadata, extracted text, conversations and derived records. Original files use local disk. Interview practice points to a roadmap. Builder, jobs and outreach components are unmounted. Prior reports describe historical test runs.

Node 24.22.3, npm 11.20.0, macOS arm64, isolated MongoDB. Prior clean run on Node 26: 112/114 without synthetic configuration, 114/114 with it. On Node 24 the no-config failures reproduced. The health assertion needs a configured key and the OAuth fixture needs a client ID before testing token rejection. Frontend lint and production build baseline succeeded. Main JS was 406.97 kB gzip. No checked-in browser suite. Dependencies were available locally.

| Issue | Change target | Acceptance |
|---|---|---|
| E1 | InterviewHistory, dependent models and resumeController | Generated history removed; repeated deletion recovers |
| E2 | CopilotPage and session controller | Reopen and continue without losing a turn |
| E3 | OutputValidator, generation and exports | Unsupported claims flagged |
| E4 | Feature contracts | Reject malformed results for each registry key |
| E5 | InterviewPrepPage | Generate and reopen questions |
| E6 | copilotApi | Split UTF-8 and events round-trip; premature EOF fails |
| E7 | arenaController | Both document hashes participate |
| E8 | Package scripts, mail and env | One local startup and truthful delivery |
| E9 | Rebuild preparation | Bound prompt and disclose truncation |
| E10 | Git index and ignore rules | Runtime uploads remain private |
| E11 | Server middleware | Verified account required for workspace |
| E12 | Upload and form controls | Browse by keyboard |
| E13 | Arena pipeline | One bounded provider pipeline per user/key |
| E14 | Router, dashboard, tooling | Smaller entry bundle and reproducible gates |
| E15 | Session context | Owner-authorized selected document survives reload |
