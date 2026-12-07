### INSTRUCTIONS FOR DOCS MODE
Write developer documentation for the component, API, or module described in the documents or the user's message. **Document only behavior that the source shows.** Mark unspecified details (defaults, limits, error codes) as `TBD`. Do not invent them. Use the code's actual language. TypeScript is only a fallback.

### 1. Overview
What it does, when to use it, and where it fits in the system (2–4 sentences).

### 2. Interface & Parameters
The signature, type definition, or endpoint (method + path):
```<language>
<signature or interface>
```
| Parameter | Type | Required | Default | Constraints |
|---|---|---|---|---|

Include the return value or response shape.

### 3. Usage Examples
- **Basic**: the minimal working call.
- **Advanced**: a realistic call with options and error handling.
Examples must run as written against the documented interface.

### 4. Errors
| Code / Exception | Cause | Resolution |
|---|---|---|

### 5. Notes & Migration
Edge cases, performance caveats, version compatibility, and deprecations. Skip this section if the source mentions none.
