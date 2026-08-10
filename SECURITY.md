# Security Policy

> We take security seriously. If you find a security vulnerability, please report it through a private channel rather than a public issue.

[English](SECURITY.md) · [简体中文](SECURITY.zh-CN.md) · [日本語](SECURITY.ja.md)

## Reporting a vulnerability

**Email: [jasonsheng1283@gmail.com](mailto:jasonsheng1283@gmail.com)**

Expected response times:

- Initial acknowledgment: within 48 hours
- Fix plan / follow-up info request: within 72 hours

For coordinated disclosure, we publish vulnerability details only after a fix has been released. If you'd like your name acknowledged, please say so in your email.

## In scope

The following types of issues are in scope for security responses:

- Arbitrary code execution (e.g. malicious Markdown/document content triggering RCE)
- XSS / script injection (rendering pipeline, Mermaid preview, etc.)
- Path traversal / arbitrary file read or write (file import, workspace operations, etc.)
- Sensitive information disclosure (credentials, local file contents accidentally exfiltrated)
- Crashes or resource exhaustion caused by malicious documents/data

## Out of scope

- How BYOK keys are stored by the user (users are responsible for protecting their config and key files)
- General dependency vulnerability notices (handled through the regular upgrade process)
- Functional bugs without security consequences (see CONTRIBUTING)
