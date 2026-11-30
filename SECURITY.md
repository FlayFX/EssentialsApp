# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems.
Use GitHub's private reporting instead: **Security** tab → **Report a vulnerability**.

Include what you found, how to reproduce it, and its impact. We will answer as soon as possible and credit you in the release notes if you wish.

## Scope

Of particular interest:

- a module calling native commands without the matching permission (`src/core/permissions.ts`);
- embedded web pages (Discord, social networks…) reaching the app's native commands;
- file access outside the folders a feature is meant to use (cleaner, screenshots, Claude Code conversations);
- secrets (API keys, tokens) leaking from the device.

## Supported versions

Only the latest release receives security fixes while the project is below 1.0.
