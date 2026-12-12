# MalariaScan — AI-Powered Malaria Detection & Health Platform

*Product Requirements Document · Draft v1.0 · 12 December 2026*

## 1. Overview

MalariaScan is a web platform that pairs an AI-based blood-smear screening model with a set of patient-facing health tools: symptom checking, lab/clinic location, appointment booking, telemedicine, reminders, and verifiable digital reports. The goal is to help a user go from "I feel unwell" to "I have a preliminary screening result, a nearby lab, and a doctor appointment" in one flow.

**This is a screening and triage aid, not a diagnostic device.** Every result, symptom check, and chatbot answer must carry a clear disclaimer directing the user to a licensed lab test and a qualified clinician for diagnosis and treatment.

## 2. Problem Statement

Malaria diagnosis in many regions still depends on manual microscopy by a trained technician, which is slow, inconsistent across observers, and often unavailable in low-resource or rural settings. Patients frequently delay seeking care because they can't tell whether their symptoms warrant urgent attention, don't know where the nearest testing facility is, and have no easy way to track follow-up care once treatment starts. MalariaScan addresses this by combining automated parasite detection from blood smear images with an end-to-end patient journey: symptom triage, lab discovery, booking, remote consultation, and follow-up tracking.

## 3. Goals & Objectives

- Provide a fast, consistent, AI-assisted first pass on blood smear images to flag likely-positive samples for expert confirmation.
- Reduce time-to-care by connecting symptom triage directly to lab locators and appointment booking.
- Give patients and health workers a single dashboard to track testing history, treatment, and follow-ups.
- Extend reach into low-connectivity/rural areas via multi-language support and lightweight interfaces.
- Make every generated report tamper-evident and independently verifiable (QR-based verification).

## 4. Target Users

| Persona | Needs |
| --- | --- |
| Patient / general public | Quick symptom check, find nearby testing, book appointment, understand results in their language |
| Rural/community health worker | Upload smear images in bulk, get rapid AI flag, refer confirmed cases |
| Lab technician | Review AI-flagged slides, confirm/override, issue verified report |
| Doctor / clinician | Review patient history and AI flag, conduct video consult, prescribe follow-up |
| Platform admin | Manage labs, doctors, slots, and system health |

## 5. Scope

**In scope (v1):** web app (responsive), ML inference service for smear classification, the 14 features listed in Section 6, WebSocket-based video consultation, map-based locators, PDF/QR reporting.\
**Out of scope (v1):** native mobile apps, insurance/billing integration, EHR interoperability (HL7/FHIR) — flagged as a strong v2 candidate given the clinical context.

## 6. Feature Requirements

### 6.1 Malaria Parasite Detection (core ML feature)

- User/health-worker uploads a blood smear microscope image (or batch of images).
- Model returns: parasite detected (yes/no), estimated parasitemia level, species indication if the dataset supports it, and a confidence score.
- Flag low-confidence results for mandatory human (lab tech) review before any report is finalized — never auto-release a positive/negative result without a review gate in v1.
- Store original image + model output + reviewer decision for audit trail.

### 6.2 Symptom & Risk Checker

- Structured questionnaire (fever pattern, chills, travel history, recent mosquito exposure, region risk level).
- Produces a risk tier (low/medium/high) with a plain-language explanation, not a diagnosis.
- Routes high-risk users directly to the Red-Flag guide and nearest lab locator.

### 6.3 Timely Health Tracker

- Patient logs temperature, symptoms, and medication adherence over time.
- Simple trend view (is the fever pattern improving or worsening).
- Feeds the analytics dashboard.

### 6.4 Red-Flag & Emergency Guide / Alert

- Checklist of danger signs (e.g., severe weakness, repeated vomiting, seizures, breathing difficulty, altered consciousness).
- If any red flag is selected, show an immediate "seek emergency care now" banner with nearest emergency facility, bypassing normal booking flow.

### 6.5 Symptom MCQ (quick self-check)

- Short multiple-choice quiz distinct from the full risk checker — a 60-second "should I be worried" entry point that can upsell into the full checker.

### 6.6 Nearest Testing Lab Locator

- Map view (OpenStreetMap) of labs/clinics offering malaria testing, with distance, hours, and whether they accept walk-ins.
- Filter by test type (RDT/microscopy/PCR) where data is available.

### 6.7 Appointment Slot Booking

- Calendar-based slot picker per lab/doctor.
- Confirmation email via EmailJS on booking (service/template already identified in your setup — move these into environment variables rather than client-side code; see Section 9).
- Reschedule/cancel flow with capacity limits per slot.

### 6.8 Visual Analytics Dashboard

- Per-patient: symptom trend, test history, treatment timeline.
- Per-lab/admin (if in scope): case volume, positivity rate, turnaround time.
- Charts should fail gracefully (no data yet) rather than error for new users.

### 6.9 PDF Report Generation

- Generates a formatted report: patient details, test image reference, AI result, reviewer sign-off, date/time, lab identity.
- Includes the QR verification code (6.10) embedded in the PDF.

### 6.10 QR Code Report Verification

- Each finalized report gets a unique, signed token encoded as a QR code.
- Scanning (or visiting a verification URL) confirms the report is genuine and unaltered, without exposing full patient data to an anonymous scanner — show only pass/fail authenticity + report ID, require login for full detail.

### 6.11 Chatbot

- Answers general malaria/health FAQs and helps navigate the platform (e.g., "book me a test near me").
- Powered by an LLM via OpenRouter (key to be stored server-side only — see Section 9).
- Must include a standing disclaimer that it does not diagnose and should escalate red-flag language to the Emergency Guide immediately.

### 6.12 Medication & Follow-Up Reminder

- Scheduled reminders (push/email/SMS — pick channel per deployment budget) for medication doses and follow-up test dates.
- Missed-dose tracking feeds back into the health tracker.

### 6.13 Multi-Language Support

- UI string externalization (i18n) from day one; start with the languages your target regions actually need.
- Chatbot and reminder content should respect the same language setting.

### 6.14 Live Doctor Video Call (WebSocket)

- WebSocket signaling layer for call setup (offer/answer/ICE candidate exchange) paired with WebRTC for the actual audio/video stream — WebSockets alone don't carry media, they coordinate the connection.
- Queue/waiting-room UX when no doctor is immediately available.
- Session must be access-controlled (only the booked patient and assigned doctor can join a given call room).

### 6.15 Clinic Locator Map

- Same map infrastructure as 6.6, generalized to all clinic types, not just testing labs.

## 7. ML Model Requirements

- **Data**: your existing labeled blood-smear dataset; confirm licensing/consent status before any public deployment, and document class balance (infected vs. uninfected, and species breakdown if applicable).
- **Pipeline**: preprocessing (staining normalization, cell segmentation), a classification/detection model (e.g., CNN-based; object detection if you need per-parasite localization, not just image-level classification), and a confidence-threshold gate feeding the human review step (6.1).
- **Evaluation**: report sensitivity/recall as the headline metric (missing a true positive is worse than a false alarm in this context), alongside specificity and AUC; validate on a held-out set that wasn't used for any hyperparameter tuning.
- **Serving**: a separate inference service behind an API, called by the web backend — keep the model out of the browser/client for v1 unless you specifically want on-device inference.
- **Drift monitoring**: track model performance over time as new smear sources/scanners get added; staining and imaging equipment varies a lot between labs.

## 8. System Architecture (suggested)

&#91;embedded content: architecture · web app, backend API, and five backing services\]

- **Frontend**: web app (responsive) — framework of your choice.
- **Backend API**: handles auth, bookings, reports, orchestrates calls to the ML inference service and third-party integrations.
- **ML inference service**: separate deployable unit, swappable without redeploying the whole backend.
- **Realtime layer**: WebSocket server for call signaling and chat/notifications.
- **Maps**: OpenStreetMap tiles + a geocoding/routing provider (e.g., OSRM or similar) for distance/ETA to labs and clinics.
- **Storage**: object storage for smear images and generated PDFs; relational DB for patients, bookings, reports.

## 8a. Suggested Tech Stack

**Frontend**

- React (or Next.js) for a responsive web app
- Tailwind CSS or a component library for styling
- React Query / Redux Toolkit for API and realtime state
- Recharts or Chart.js for the analytics dashboard
- Leaflet.js with OpenStreetMap tiles for maps

**Backend**

- Node.js (Express/NestJS) or Python (FastAPI/Django) — Python pairs well if the backend team shares code or models with the ML team
- JWT-based auth with role-based access (patient / lab tech / doctor / admin)
- Socket.io or native WebSocket (ws) for call signaling and live notifications
- EmailJS (already provisioned) for appointment confirmations
- Puppeteer/wkhtmltopdf (server-side) or pdf-lib/jsPDF (client-side) for PDF reports
- A QR code library (e.g. `qrcode`) for report verification codes

**ML / Inference**

- PyTorch or TensorFlow/Keras for training the detection model
- OpenCV / scikit-image for smear image preprocessing
- FastAPI, TorchServe, or TensorFlow Serving for a dedicated inference API, kept separate from the main backend
- MLflow or Weights & Biases for experiment tracking — worth the overhead given this is a medical use case

**Data & Storage**

- PostgreSQL for patients, bookings, reports, and the audit log
- S3-compatible object storage (AWS S3, Cloudflare R2, or self-hosted MinIO) for smear images and generated PDFs
- Redis for sessions, rate-limiting, and call-room state

**Video Calling**

- WebRTC for the actual audio/video stream; the WebSocket server only handles signaling (offer/answer/ICE exchange)
- A TURN server (e.g. coturn) is needed for users behind restrictive NATs/firewalls, or calls will fail to connect for a chunk of users

**Maps & Location**

- OpenStreetMap tiles + Leaflet on the frontend
- Nominatim (OSM) or OSRM for geocoding/routing and distance/ETA to labs and clinics

**AI / Chatbot**

- OpenRouter API, called server-side only (never from the browser), for chatbot responses and any LLM-assisted triage copy

**Infrastructure**

- Docker containers on a cloud provider (AWS/GCP/Azure) or a PaaS (Render, Railway) for faster v1 shipping
- GitHub Actions for CI/CD
- Sentry (or similar) for error tracking — worth having given this handles health data

## 9. Third-Party Integrations & Credentials

Your uploaded file lists: an OpenRouter API key, and EmailJS service ID, template ID, public key, plus an organizer email. A few important handling notes:

- **Never hardcode the OpenRouter key in frontend/client code.** It should live server-side (environment variable or secrets manager) and be called only from your backend, since anything shipped to a browser is visible to any user.
- EmailJS's public key is designed to be used client-side, but the service/template IDs should still come from environment config rather than being hardcoded, to make rotation easy.
- Treat the uploaded `.txt` file itself as a secret — don't commit it to a public repo, and consider rotating the OpenRouter key since it has already been shared in plaintext once.

## 10. Non-Functional Requirements

- **Privacy/security**: this handles health data — encrypt data at rest and in transit, apply strict access control to patient records, and keep an audit log of who viewed/edited each report.
- **Regulatory**: check local medical-device/software regulations for AI-assisted diagnostic tools before public launch; a "screening aid, not a diagnosis" framing reduces but does not eliminate regulatory scope.
- **Reliability**: lab locator and emergency guide should work even in degraded network conditions (low-bandwidth fallback).
- **Accessibility**: red-flag/emergency content should meet basic accessibility standards (readable without color-only cues, screen-reader friendly).

## 11. Success Metrics

- Model sensitivity/specificity on held-out validation data.
- Time from symptom-checker start to booked appointment (funnel completion).
- % of high-risk users who reach the red-flag guide within one interaction.
- Report turnaround time (upload to verified PDF).
- Chatbot escalation accuracy (red-flag language correctly routed to Emergency Guide).

## 12. Risks & Mitigations

| Risk | Mitigation |
| --- | --- |
| Model false negatives delay real treatment | Mandatory human review gate on uncertain/positive cases; never auto-finalize |
| Users treat chatbot/AI result as a diagnosis | Persistent, prominent disclaimers; red-flag auto-escalation |
| API keys leaked client-side | Server-side secret storage; key rotation plan |
| Video call misuse/unauthorized join | Per-booking access tokens, no public call links |
| Low adoption in low-connectivity areas | Lightweight fallback UI, offline-tolerant symptom checker |

## 13. Suggested Milestones

1. Core ML inference service + review workflow (6.1)
2. Symptom checker, MCQ, red-flag guide (6.2, 6.4, 6.5)
3. Lab/clinic locator + booking + email confirmation (6.6, 6.7, 6.15)
4. Dashboard + PDF report + QR verification (6.8–6.10)
5. Chatbot + reminders + multi-language (6.11–6.13)
6. Live video consultation (6.14) — build last; it's the most infrastructure-heavy piece

## 14. Medical & Legal Disclaimer

MalariaScan is a triage and screening support tool. It does not provide a medical diagnosis. All AI-flagged results require confirmation by a qualified lab professional, and all treatment decisions must be made by a licensed clinician. This disclaimer should appear on every screen that shows a risk score, AI result, or chatbot response.
