# Intersophia FAQ

Static FAQ landing page for the Intersophia student society. The project is framework-free and uses a small amount of vanilla JavaScript to hydrate content from `frontend/assets/faq-data.json`.

## Project structure

- `frontend/index.html` – base markup for desktop and mobile layouts.
- `frontend/assets/css/legal.css` - stylesheet for the privacy policy and terms.
- `frontend/assets/js/main.js` – data loading, desktop question switcher, and mobile accordion logic.
- `frontend/assets/faq-data.json` – FAQ content organised into sections/items.

## Running locally

No build step is required. Serve `frontend/` over HTTP to load the JavaScript modules and FAQ data:

```powershell
npx serve frontend
```

Then visit the URL printed in the terminal (default `http://localhost:3000`).

## Key UX details

- Desktop view keeps the logo and socials bar fixed while the answer card scrolls independently.
- Sidebar links update a single shared answer panel and preserve the current question in the URL hash.
- Mobile view swaps to an accordion with guided icon highlights and auto-scroll that respects `prefers-reduced-motion`.
- Custom dark theme tokens and branded scrollbars keep the experience consistent across layouts.

## Deployment

The site is designed to work on GitHub Pages. A published demo lives at <https://otisred.github.io/Intersophia/>.

## PostgreSQL integration test

Start a disposable local PostgreSQL instance with a database named
`intersophia_test`. The test role needs permission to create a schema in that
database. Set `INTERSOPHIA_TEST_POSTGRES_DSN` and run the test from the repository root.

```powershell
$env:INTERSOPHIA_TEST_POSTGRES_DSN = 'host=127.0.0.1 port=55432 dbname=intersophia_test user=postgres sslmode=disable'
python -m unittest -v tests.test_postgres_annotation_export
```

The test uses a fresh schema, runs the PostgreSQL migrations, and removes the
schema at the end. It skips without the test DSN. It uses a GitHub publisher
stub, so it does not create external issues.

## Local SonarQube analysis

Run from the repository root with the local SonarQube server available and a
`SONAR_TOKEN` that can analyze the private project `intersophia-local`.
Install the application requirements and `coverage` in a Python environment
before generating the report.

```powershell
python -m coverage run --branch -m unittest discover
python -m coverage xml
$env:SONAR_HOST_URL = 'http://127.0.0.1:9000'
npx.cmd --yes @sonar/scan
```

The report covers the Python tests. The scanner also analyzes the first-party
frontend, excluding the vendored HTML capture library.
