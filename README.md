# ParaSight AI

React + Vite frontend prepared for Vercel. Copy `.env.example` to `.env.local` for local development, and add the same values in Vercel Project Settings → Environment Variables.

## Accounts

Accounts use the Vercel API and Neon Postgres; there is no Supabase dependency. Set `DATABASE_URL` to a Neon connection string. Registration stores a PBKDF2 password hash, creates an HTTP-only session cookie, and sends the user to their dashboard on success. No database tables need manual setup; the API creates them on first use.

Admin accounts are promoted manually in the Neon SQL editor after registration: `UPDATE parasight_users SET role='admin' WHERE email='your-admin@example.com';`. Admin sign-in then checks the database role. The dashboard is a starting point for patient actions; it does not yet save medical records. Password reset is not included.

## Dataset and model

The external training folder currently contains 13,779 PNG images per class. Keep the dataset outside GitHub. The classifier runs as a separate Python API; Vercel's frontend functions proxy requests to it. Before real use, confirm dataset licensing and provenance, evaluate sensitivity/recall and specificity on held-out groups, and require qualified human review. This prototype is screening support, never a diagnosis.

The training script uses grouped train/validation/test splits and saves `parasight_cnn.pth` and `metrics.json` under `ml/artifacts/`. Run `py ml/train.py --data "C:\path\to\Dataset" --epochs 6` in an environment with PyTorch, NumPy, and Pillow. The completed local run used 21,260 training, 3,239 validation, and 3,059 test crops, grouped by source prefix. Held-out test metrics: sensitivity 93.8%, specificity 97.5%, AUC 98.8%. These results apply only to this dataset split and do not establish clinical performance.

To deploy the Python inference service, build from the repository root with `docker build -f ml/Dockerfile -t parasight-model .`, then deploy the image to a Docker-compatible host with `MODEL_API_KEY` set. Add that service's HTTPS URL as Vercel `MODEL_API_URL` and set the same secret as Vercel `MODEL_API_KEY`; redeploy Vercel. The website's `/api/screen` function proxies image uploads to it. The upload accepts individual cell crops up to 3 MB, not whole-smear slide images.

## Deployment notes

Set `OPENROUTER_API_KEY` and optional `OPENROUTER_MODEL` for the server-side care guide. Appointment confirmation uses the EmailJS public browser credentials in `VITE_EMAILJS_SERVICE_ID`, `VITE_EMAILJS_TEMPLATE_ID`, `VITE_EMAILJS_PUBLIC_KEY`, and `VITE_ORGANIZER_EMAIL`. Configure the EmailJS template variables to match the appointment form. Keep the database credential out of `VITE_` variables and never commit `.env.local`.
