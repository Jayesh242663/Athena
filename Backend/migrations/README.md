# Project Athena Database Migrations

This directory contains the sequential, versioned SQL migration scripts for Project Athena.

## Migration Sequence

| Migration | Name | Description |
|---|---|---|
| `001_core_schema.sql` | Core Athena Schema | Multi-tenant profiles, projects, documents, pgvector HNSW chunks, normalized chats, knowledge graphs, audit logs, and vector match RPCs. |
| `002_multi_model.sql` | Multi-Model Orchestration | Settings and provider credentials for multi-model consensus and debates. |
| `003_personalities.sql` | AI Personality Index | Custom AI personas with traits, constraints, and system prompts. |
| `004_response_config.sql` | Response Customization | Granular response formatting, tone, verbosity, and citation configuration. |
| `005_performance_tracking.sql` | Response Metrics & Telemetry | Latency tracking, token consumption metrics, and user feedback ratings. |
| `006_file_management_system.sql` | File Management & Storage | Checksum deduplication, file tagging, storage quota metrics, and archival support. |

## Running Migrations

Apply migrations sequentially in Supabase SQL Editor or via Supabase CLI:
```bash
supabase db push
```
All migration SQL files are protected in `.gitignore` to prevent sensitive environmental configurations from leaking.
