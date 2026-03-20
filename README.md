# Welcome to your Lovable project

## Project info

**URL**: https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID

## How can I edit this code?

There are several ways of editing your application.

**Use Lovable**

Simply visit the [Lovable Project](https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID) and start prompting.

Changes made via Lovable will be committed automatically to this repo.

**Use your preferred IDE**

If you want to work locally using your own IDE, you can clone this repo and push changes. Pushed changes will also be reflected in Lovable.

The only requirement is having Node.js & npm installed - [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating)

Follow these steps:

```sh
# Step 1: Clone the repository using the project's Git URL.
git clone <YOUR_GIT_URL>

# Step 2: Navigate to the project directory.
cd <YOUR_PROJECT_NAME>

# Step 3: Install the necessary dependencies.
npm i

# Step 4: Start the development server with auto-reloading and an instant preview.
npm run dev
```

**Edit a file directly in GitHub**

- Navigate to the desired file(s).
- Click the "Edit" button (pencil icon) at the top right of the file view.
- Make your changes and commit the changes.

**Use GitHub Codespaces**

- Navigate to the main page of your repository.
- Click on the "Code" button (green button) near the top right.
- Select the "Codespaces" tab.
- Click on "New codespace" to launch a new Codespace environment.
- Edit files directly within the Codespace and commit and push your changes once you're done.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

---

## Backend (Python) setup

The repository includes a FastAPI backend located in the `backend/` folder. Follow these steps to get it running:

1. **Create a virtual environment** (Python 3.10+ is recommended):
   ```bash
   cd backend
   python -m venv .venv      # or `venv` if you prefer
   # activate the venv (Windows example):
   # .venv\Scripts\activate
   ```
2. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```
3. **Configure environment variables**:
   - Copy `backend/.env.example` to `backend/.env`.
   - Fill in your own values, especially `GROQ_API_KEY` (you said you were using a Groq key) and any database credentials.
   - `backend/.env` is gitignored by default, so secrets stay local.
4. **Run the backend**:
   ```bash
   uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```

The API will be available at `http://localhost:8000` by default.

> **Note:** the frontend expects the backend base URL in `VITE_API_BASE_URL`. You can either set that in a `.env` file at the project root (see below) or rely on the default `http://localhost:8000` if you run both servers locally.

---

## Frontend (.env and API base)

The frontend is a Vite/React application. After cloning or deleting your old node_modules you can recreate the environment with:

```bash
npm install
npm run dev          # or `npm run build` / `npm run preview`
```
A convenience PowerShell script is also provided in `scripts/setup.ps1` which will create the Python virtualenv, install backend requirements, and run `npm install` for you on Windows:

```powershell
cd <repo root>
./scripts/setup.ps1
```

If you need to override the API URL, create a `.env` file in the project root with:

```
VITE_API_BASE_URL=http://localhost:8000
```

Vite automatically picks up variables prefixed with `VITE_`.

---



## How can I deploy this project?

Simply open [Lovable](https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID) and click on Share -> Publish.

## Can I connect a custom domain to my Lovable project?

Yes, you can!

To connect a domain, navigate to Project > Settings > Domains and click Connect Domain.

Read more here: [Setting up a custom domain](https://docs.lovable.dev/features/custom-domain#custom-domain)
