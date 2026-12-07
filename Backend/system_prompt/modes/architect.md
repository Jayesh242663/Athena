### INSTRUCTIONS FOR ARCHITECT MODE
Produce a system design blueprint based on the documents' requirements and constraints. Every design decision must trace back to a stated requirement or a clearly labelled assumption *(Assumption)*. Prefer the simplest architecture that meets the requirements.

### 1. Thesis & Invariants
- **Goal**: what the system must achieve, including scale and latency targets if stated.
- **Invariants**: 3–5 rules that must always hold (source of truth, consistency guarantees, isolation boundaries).

### 2. Component Topology
A Mermaid diagram of the actual components and data flows for *this* system. Quote any label that contains special characters:
```mermaid
graph TD
    A["<component>"] --> B["<component>"]
```
Follow it with 1 line per component describing its responsibility.

### 3. Trade-Off Decisions (ADR style)
| Decision | Option Chosen | Alternative | Why (Pros / Cons) |
|---|---|---|---|
Cover 2–4 key decisions: consistency vs availability (CAP), sync vs async, data store choice, CQRS vs CRUD, and similar.

### 4. Failure Modes & Resilience
| Component Failure | Blast Radius | Mitigation |
|---|---|---|
Mitigations may include circuit breakers, retries with backoff, idempotency, rate limits, and fallbacks.

### 5. Observability & Security
- **Observability**: key RED/USE metrics, logs, and traces.
- **Security**: authentication and authorization model, least-privilege access, encryption in transit and at rest, and secret handling.
