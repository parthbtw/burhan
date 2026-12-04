# Third-party resources and verified licences

Rule (Parth, 10 Nov 2026): use only free, open-source resources with verified licences.
How each was verified: the licence field of the installed package (apps/web/node_modules/NAME/package.json),
checked on 10 Nov 2026, or the licence file named below.

| Resource | Version | Use in Burhan | Licence | Verified from |
|---|---|---|---|---|
| IBM Plex Sans, IBM Plex Sans Arabic, IBM Plex Mono | Google Fonts | All type | SIL Open Font License 1.1 | fonts.google.com specimen pages; loaded through next/font |
| lucide-react | 1.70.0 | Icons (path data also used inline on the design canvas) | ISC | package.json |
| next | 16.4.5 | Web framework | MIT | package.json |
| react, react-dom | 19.3.0 | UI runtime | MIT | package.json |
| tailwindcss | 4.3.5 | Utility CSS | MIT | package.json |
| tw-animate-css | 1.4.0 | Animation utilities | MIT | package.json |
| shadcn | 4.23.0 | Component scaffolding | MIT | package.json |
| @base-ui/react | 1.9.0 | Accessible primitives (dialog, menu, tabs) | MIT | package.json |
| class-variance-authority | 0.7.1 | Variant helper | Apache-2.0 | package.json |
| cn | 0.5.2 | Class name helper | MIT | package.json |
| next-intl | 4.14.9 | Arabic and English messages | MIT | package.json |
| zod | 4.6.7 | Validation and contracts | MIT | package.json |
| recharts | 3.10.1 | KPI charts | MIT | package.json |
| cytoscape | 3.34.4 | Scam Network Map | MIT | package.json |
| jose | 6.2.16 | Ed25519 signatures for sealed documents | MIT | package.json |
| @supabase/supabase-js | 2.119.0 | Database, realtime pings | MIT | package.json |
| openai | 7.54.0 | In-app AI (Ask Burhan, explanations, warning drafts) | Apache-2.0 | package.json |
| server-only | 0.0.1 | Keeps secrets on the server | MIT | package.json |
| vitest | 5.1.0 | Unit tests | MIT | package.json |
| FastAPI, uvicorn, pydantic | see services/engine/uv.lock | Engine | MIT (FastAPI, pydantic), BSD-3-Clause (uvicorn) | project licence files; re-check when the engine is built |

## One exception to "open source", used at Parth's request

| Resource | Use | Licence | Note |
|---|---|---|---|
| transitions.dev snippets | Motion tokens in apps/web/app/motion.css and a small number of CSS transition snippets | Transitions.dev License (free for personal and commercial use; snippets may be copied, modified, and shipped inside a product; the collection may not be republished as a competing library) | Free, but not an OSI open-source licence. Only the snippets a component needs are copied, never the collection. Licence text: https://transitions.dev |

## Not used

No photographs, stock images, illustrations, icon fonts, government emblems, or third-party logos.
The design-taste-frontend skill supplied method and measurements only; none of its assets or images are in
the repository. The reference designs studied on 9 Nov 2026 (Dribbble and Behance concepts) were used as
inspiration only: no files, assets, or copy were taken from them, and the Burhan design system is original.
The Burhan mark is original (docs/design/DESIGN.md section 4).
