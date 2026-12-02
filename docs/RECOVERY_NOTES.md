# Project structure and recovery notes

## Runtime structure

The project is a Vite + React + TypeScript frontend with an Express server entry point. It does not use a `pages/` directory in this backup.

```text
gr-studios-ai-store/
├── index.html
├── package.json
├── package-lock.json
├── vite.config.ts
├── tsconfig.json
├── server.ts
├── firebase-applet-config.json
├── firestore.rules
├── supabase.schema.sql
├── .env.example
├── public/
│   ├── icons and manifests
│   └── service workers
├── src/
│   ├── main.tsx
│   ├── App.tsx
│   ├── index.css
│   ├── components/
│   ├── lib/
│   └── services/
├── docs/
└── scripts/
```

## Why root files remain at root

`package.json` runs `tsx server.ts` for development and bundles `server.ts` for production. Moving that file would break the existing scripts unless they were changed. Vite also expects the HTML entry point at the project root by default.

## Standalone utilities

- `scripts/development/sandbox.ts` is a small WebAuthn debugging utility.
- `scripts/legacy-maintenance/fix_likes.ts` is a legacy source-editing script. Its hard-coded target paths refer to files not present in this archive. Do not run it against this project without first updating and reviewing its targets.

## Environment safety

`.env.example` is a template only and should contain no live credentials. Put real configuration in a local `.env` file that is excluded from version control. The original archive's `.env.example` contained a populated VAPID key value; the organized copy has cleared populated environment values. If those values were real credentials and the ZIP was shared, rotate the affected credentials.

## Recovery scope

This organization pass preserves the application source paths and runtime entry points, adds documentation, and moves only two standalone utility files that are not referenced by the package scripts. It does not claim to repair the blank live site or prove that production APIs work. Build and runtime verification must be run in the intended development environment.
