# ParaSight AI

React + Vite frontend prepared for Vercel. Copy `.env.example` to `.env.local` for local development, and add the same values in Vercel Project Settings → Environment Variables.

## Accounts

Accounts use the Vercel API and Neon Postgres; there is no Supabase dependency. Set `DATABASE_URL` to a Neon connection string. Registration stores a PBKDF2 password hash, creates an HTTP-only session cookie, and sends the user to their dashboard on success. No database tables need manual setup; the API creates them on first use.

Password resets use Resend. Verify a sender domain, then set `RESEND_API_KEY`, `EMAIL_FROM`, and the deployed `APP_URL`. Admin accounts are promoted manually in the Neon SQL editor after registration: `UPDATE parasight_users SET role='admin' WHERE email='your-admin@example.com';`. Admin sign-in then checks the database role. The dashboard is a starting point for patient actions; it does not yet save medical records.

## Dataset and model

`Dataset/Parasitized` and `Dataset/Uninfected` contain 13,780 PNG images per class. The dataset is not loaded or trained by the website yet. Train an image classifier separately and deploy inference as a Python API; Vercel's frontend functions are not a suitable host for a PyTorch/TensorFlow model. Before real use, confirm dataset licensing and provenance, create train/validation/test splits grouped by source slide or patient to prevent leakage, evaluate sensitivity/recall and specificity on held-out data, calibrate confidence thresholds, and require qualified human review. The model must be presented as screening support, never a diagnosis.

## Deployment notes

Set `OPENROUTER_API_KEY` and optional `OPENROUTER_MODEL` for the server-side care guide. Appointment confirmation uses the EmailJS public browser credentials in `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID`, `VITE_EMAILJS_PUBLIC_KEY`, and `VITE_ORGANIZER_EMAIL`. Configure the EmailJS template variables to match the appointment form. Keep database and email-provider secrets out of `VITE_` variables and never commit `.env.local`.
