# Project ATHENA — Comprehensive UI/UX Design System & Specification

> **Athena: Liquid Intelligence Platform**  
> *Next-generation autonomous knowledge synthesis, dynamic knowledge graphs, multi-hop reasoning, and multi-source verification.*

---

## 1. Design Philosophy & Aesthetic Core

Project Athena adheres to a **Flat Dark Monochromatic & High-Density Developer/Intelligence Interface** paradigm. It draws inspiration from mission-critical flight telemetry, IDEs, Bloomberg Terminal density, and modern minimalist scientific tools (Linear, Raycast, Vercel).

### 1.1 Core Principles
1. **Monochromatic Restraint with Purposeful Accents:**  
   The primary visual plane is built with calibrated grayscale layers (`#121212` to `#242424`) with pure contrast text (`#ededed`). Color is used strictly for semantic status, telemetry confidence, entity classification, and system alerts.
2. **High-Density Information Architecture:**  
   Minimal unnecessary padding, crisp 1px borders, compact monospace telemetry labels, and clear structural hierarchy designed for researchers, analysts, and engineers.
3. **Subtle Depth via Translucency & Glassmorphism:**  
   Layering is communicated via backdrop blur (`blur(20px)`), subtle 1px border highlights, and surface shading rather than heavy drop shadows.
4. **Kinetic Feedback & Micro-Interactions:**  
   Smooth cubic-bezier transitions (`cubic-bezier(0.16, 1, 0.3, 1)`), interactive dotted background grids, and responsive hover feedback ensure the interface feels alive and tactile.

---

## 2. Color Palette & Token Architecture

The color system is organized into structural background tiers, border hierarchies, text luminance scales, and semantic functional accents.

### 2.1 CSS Custom Properties & Hex Matrix

```css
:root {
  /* ── Background Hierarchy ── */
  --bg-deep:        #121212;  /* Canvas backdrop, sidebar rail, dark sub-panels */
  --bg-mid:         #171717;  /* Primary application background */
  --bg-surface:     #1c1c1c;  /* Cards, containers, header bar, panels */
  --bg-elevated:    #242424;  /* Hovered cards, active states, dropdown menus */
  --bg-hover:       #2a2a2a;  /* Interactive hover states */

  /* ── Border System (1px Structural Lines) ── */
  --border-subtle:  #242424;  /* Table dividing rules, subtle dividers */
  --border-mid:     #2e2e2e;  /* Standard container & card borders */
  --border-bright:  #3e3e3e;  /* Active/focused card borders, modal boundaries */
  --border-focus:   #444444;  /* Input & interactive component focus outlines */

  /* ── Typography Luminance ── */
  --color-primary:   #ededed; /* Primary headings, body text, active labels */
  --color-secondary: #a1a1a1; /* Supporting copy, secondary metadata, inactive tabs */
  --color-muted:     #666666; /* Placeholders, timestamps, disabled items */
  --color-outline:   #444444; /* Guide lines, decorative brackets */

  /* ── Neutral & Accent Radiance ── */
  --accent-neutral:        #ededed;
  --accent-neutral-bg:     rgba(255, 255, 255, 0.08);
  --accent-neutral-border: rgba(255, 255, 255, 0.2);

 

  /* ── Geometry & Motion ── */
  --radius-sm: 6px;           /* Buttons, badges, input fields */
  --radius-md: 8px;           /* Cards, dropdowns, table wrappers */
  --radius-lg: 12px;          /* Modals, large panels */
  --radius-full: 9999px;      /* Pill badges, prompt input bar */
  --ease-standard: cubic-bezier(0.16, 1, 0.3, 1);
}
```

### 2.2 Semantic Color Mapping Table

| Element / Concept | Base Color | Background Tint | Usage Context |
| :--- | :--- | :--- | :--- |
| **Primary Text / Actions** | `#ededed` | `rgba(255,255,255,0.08)` | Main headings, primary buttons, active icons |
| **Secondary Metadata** | `#a1a1a1` | `transparent` | Sub-labels, table column headers, helper text |
| **Verified Evidence** | `#34d399` | `rgba(52, 211, 153, 0.1)` | Confirmed facts, high confidence (>85%) |
| **Contradictions / Conflicts**| `#EF4444` | `rgba(239, 68, 68, 0.1)` | Conflicting claims, deletion triggers, errors |
| **Hypothesis / Exploration** | `#F59E0B` | `rgba(245, 158, 11, 0.1)` | Generated hypotheses, medium confidence (50-85%) |
| **Knowledge Entities / Vector**| `#38bdf8` | `rgba(56, 189, 248, 0.1)` | Entity nodes, document sources, vectors |
| **Inference / Reasoning** | `#c084fc` | `rgba(192, 132, 252, 0.1)`| Multi-hop reasoning steps, graph relationships |

---

## 3. Typography & Iconography System

### 3.1 Typefaces
* **Primary Interface Font:** `'Inter'`, `-apple-system`, `BlinkMacSystemFont`, `"Segoe UI"`, `sans-serif`  
  *Clean, highly legible geometric sans-serif tuned for screen interfaces.*
* **Telemetry & Code Font:** `'JetBrains Mono'`, `monospace`  
  *Used for metric counters, data tables, node IDs, confidence ratings, timestamps, and queries.*

### 3.2 Typography Scale

| Token / Class | Font Family | Size | Weight | Line Height | Tracking | Purpose |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `display-xl` | Inter | 32px | 700 / 800 | 1.2 | -0.03em | Hero headlines, landing callouts |
| `h1` | Inter | 22px | 600 | 1.3 | -0.02em | Page headers, primary section titles |
| `h2` | Inter | 16px | 600 | 1.4 | -0.01em | Modal headers, card category titles |
| `body` | Inter | 13px–14px | 400 | 1.5 | normal | Paragraphs, report content, form fields |
| `body-sm` | Inter | 12px | 400 | 1.4 | normal | Subtitle text, tooltip descriptions |
| `mono-label` | JetBrains Mono | 10px–11px | 600 | 1.2 | +0.08em | Uppercase badges, category markers |
| `mono-value` | JetBrains Mono | 12px–13px | 500 | 1.3 | normal | Token counters, graph metrics, coordinates |

### 3.3 Iconography Standards
* **Icon Set:** Google Material Symbols Outlined (Variable Font).
* **Configuration:**
  ```css
  .material-symbols-outlined {
    font-family: 'Material Symbols Outlined';
    font-variation-settings: 'FILL' 0, 'wght' 300, 'GRAD' 0, 'opsz' 20;
    font-feature-settings: 'liga';
    -webkit-font-feature-settings: 'liga';
    display: inline-flex;
    align-items: center;
    justify-content: center;
    vertical-align: middle;
    user-select: none;
  }
  ```
* **Flash Prevention:** Loaded via `<link ... &display=block />` combined with preconnected Google Font origins to eliminate FOIT/FOUT (raw text flashing before icon render).

---

## 4. Layout Architecture & Structure

```
+-----------------------------------------------------------------------------------------+
|                                  TOP NAVIGATION / STATUS BAR                            |
+---------+-------------------------------------------------------------------------------+
|         |                                                                               |
|         |  [Breadcrumbs / Page Title]                   [Live Status] [User Profile]    |
|         |                                                                               |
| SIDEBAR |-------------------------------------------------------------------------------+
|  RAIL   |                                                                               |
|         |  PAGE WORKSPACE / CANVAS                                                      |
|  (64px  |                                                                               |
|    or   |  * Knowledge Graph Canvas (Cytoscape / React Flow)                            |
|  240px) |  * Document Matrix / Library Grid                                             |
|         |  * Multi-Hop Reasoning Stream                                                 |
|         |  * Visualizer Charts / ECharts Canvas                                         |
|         |                                                                               |
|         |-------------------------------------------------------------------------------+
|         |                 FLOATING PROMPT & INTELLIGENCE CAPSULE                        |
+---------+-------------------------------------------------------------------------------+
```

### 4.1 Layout Components
1. **Sidebar Navigation Rail:**
   - Width: `64px` collapsed (icon-only with hover tooltips) or `240px` expanded.
   - Fixed left border: `1px solid var(--border-mid)`.
   - Active route styling: Left vertical indicator bar (`2px` solid `#ededed`), background `var(--bg-elevated)`.
2. **Interactive Background Canvas:**
   - Underlaid with an interactive dynamic dotted grid (`radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)` with 20px pitch).
   - Particle wave simulation on landing and authentication views.
3. **Workspace Viewports:**
   - 100vh full-bleed containment with independent scroll containers for navigation, inspector panels, and visual graphs.

---

## 5. UI Component Catalog & Specifications

### 5.1 Prompt Bar & Intelligence Capsule (`PromptBar.jsx`)
* **Visual Form:** Ultra-modern rounded capsule (`border-radius: 9999px`).
* **Material:** `rgba(28, 28, 28, 0.65)` with `backdrop-filter: blur(20px)`.
* **Border:** `1px solid var(--border-bright)`, transitioning to `var(--border-focus)` on `:focus-within`.
* **Features:**
  - Dynamic multi-line auto-expand.
  - Multi-agent mode selector pills (Research Agent, Reasoning Agent, Graph Explorer, Hypothesis Synthesizer).
  - Multi-file attachment chips with instant remove actions.
  - Monospace keyboard shortcut indicator (`⌘ + K` / `Enter ↵`).

### 5.2 Cards & Containers
* **Standard Card (`.card`):**
  - Background: `var(--bg-surface)` (`#1c1c1c`)
  - Border: `1px solid var(--border-mid)` (`#2e2e2e`)
  - Radius: `8px` (`var(--radius-md)`)
* **Interactive Card (`.card-interactive`):**
  - Hover effect: Background lifts to `var(--bg-elevated)` (`#242424`), border brightens to `var(--border-bright)` (`#3e3e3e`).
* **Modal Dialog (`.modal-flat`):**
  - Background: `var(--bg-surface)`
  - Border: `1px solid var(--border-bright)`
  - Shadow: `0 20px 50px rgba(0, 0, 0, 0.8)`

### 5.3 Buttons & Interactive Controls
* **Primary Button (`.btn-primary`):** High-contrast `#ededed` background, `#000` text, bold `600` weight.
* **Secondary / Flat Button (`.btn-flat`):** `var(--bg-elevated)` background, `1px solid var(--border-mid)`, hover lift to `var(--bg-hover)`.
* **Ghost Button (`.btn-ghost`):** Transparent background with hover glow.
* **Custom Dropdowns (`select`):** Clean dark surface, custom SVG chevron caret, JetBrains Mono font, 11px compact sizing.

### 5.4 Badges, Metric Pills & Status Indicators
* **Pill Badges (`.pill-badge`):** JetBrains Mono font, 10px size, uppercase letter-spacing.
* **Status Dots (`.status-dot`):** 7px circular indicators with semantic color variants:
  - Active/Live: `#ededed`
  - Processing / Amber: `#F59E0B`
  - Warning / Error: `#EF4444`
  - Queued / Muted: `#666666`

---

## 6. Page-by-Page UX Specifications

### 6.1 Home & Mission Control (`HomePage.jsx`)
* **Hero Section:** Animated Athena Brand Logo with liquid intelligence subtitle.
* **Quick Action Matrix:** Ingestion dropzone, Quick Reasoning prompt, Graph Jumpstart cards.
* **Telemetry Feed:** Live metric tags displaying active nodes, documents parsed, contradictions detected, and hypothesis confidence distribution.

### 6.2 Knowledge Graph Explorer (`GraphPage.jsx` & `KnowledgeGraph/`)
* **Canvas Engine:** Cytoscape.js & React Flow with physics layout options (force-directed, hierarchical, circular, radial).
* **Node Types:**
  - **Concept / Entity Nodes:** Outlined circles with cyan/blue accents and glyph badges.
  - **Document Nodes:** Rectangular nodes displaying filename and source metadata.
  - **Contradiction Clashes:** Highlighted pulse in red/amber with dual-directed conflicting edges.
* **Inspect & Detail Drawers:** Sliding right-hand panel displaying node attributes, confidence score, source citations, and relationship triples.

### 6.3 Document Library & Ingestion Hub (`LibraryPage.jsx`)
* **View Modes:** Toggle between High-Density Table View and Card Grid View.
* **Upload Zone:** Drag-and-drop area with support for PDF, DOCX, TXT, CSV, JSON, Markdown with live parsing progress indicators.
* **Metadata Columns:** Title, File Type badge, Entity count, Extraction status, Upload timestamp, Context menu actions.

### 6.4 Data Visualizer & Analytics Engine (`DataVisualizerPage.jsx` & `ChartEngine.jsx`)
* **Chart System:** ECharts integrations styled to match Athena dark theme.
* **Supported Visualizations:** Bar charts, Line trends, Radar skill/entity distributions, Scatter plots, Treemaps, Sunbursts.
* **Export Controls:** Instant export to SVG, PNG, JSON datasets, and raw markdown tables.

### 6.5 Reasoning & Hypothesis Lab (`ReasoningPage.jsx`)
* **Multi-Hop Step Breakdown:** Step-by-step tree visualization showing deductive steps, inductive premises, and supporting evidence.
* **Contradiction Comparator:** Side-by-side comparison cards showing conflicting claims, opposing sources, and automated resolution confidence scores.
* **Hypothesis Generator:** Card grid displaying machine-generated research suggestions, assumptions, and validation pathways.

### 6.6 Reports & Synthesis Workspace (`ReportsPage.jsx`)
* **Rich Markdown Engine:** Deep syntax highlighting for code blocks, LaTeX equation support, interactive citation popovers, and export to PDF.
* **Provenance Trail:** Every statement in synthesized reports links directly back to original document nodes in the Knowledge Graph.

### 6.7 Authentication & User Onboarding (`LoginPage.jsx`, `SignupPage.jsx`, `OnboardingPage.jsx`)
* **Atmosphere:** Centered glassmorphic card layered above the interactive particle wave canvas.
* **Forms:** High-density flat inputs, single-click social auth, step-by-step role & research domain onboarding wizard.

---

## 7. Motion, Animations & Micro-Interactions

| Animation Name | Trigger / Target | Duration & Easing | Visual Behavior |
| :--- | :--- | :--- | :--- |
| **Card Hover Lift** | Cursor hover on interactive cards | `150ms ease` | Border brightens (`#2e2e2e` → `#3e3e3e`), subtle background lift |
| **Active Nav Indicator** | Page route transition | `200ms cubic-bezier(0.16, 1, 0.3, 1)` | Left border slide and fade-in |
| **Radar / Pulse Ring** | Active reasoning agents & nodes | `2s infinite linear` | Concentric expanding ring with opacity fade |
| **Particle Mesh Wave** | Canvas backdrop on landing/auth | `60fps continuous` | Smooth sine wave undulation reacting to cursor position |
| **Spinner Rotation** | Asynchronous loaders | `1.2s linear infinite` | 360deg rotational spin on loading glyphs |

---

## 8. Accessibility & Quality Standards

1. **Contrast Compliance:** All text layers achieve minimum WCAG AAA/AA contrast against their respective background tiers (e.g. `#ededed` on `#121212` has a contrast ratio of > 15:1).
2. **Keyboard Navigation:** Full tab-indexing across Sidebar, PromptBar, Modals, Graph Controls, and Data Tables.
3. **Reduced Motion Support:** All continuous canvas animations honor `@media (prefers-reduced-motion: reduce)`.
4. **Responsive Breakpoints:**
   - Mobile (`< 768px`): Sidebar collapses to bottom sheet or hidden drawer; high-density tables switch to stacked cards.
   - Tablet (`768px - 1024px`): Collapsed sidebar rail (64px); 2-column dashboard grids.
   - Desktop (`> 1024px`): Full expanded layout with persistent inspector drawers and multi-column split views.

---

*Athena Design System Specification — Built for speed, clarity, and autonomous knowledge discovery.*
