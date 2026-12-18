# Reporting a vulnerability

Use [GitHub private vulnerability reporting](https://github.com/zeroweight-ai/open-desktop-companion/security/advisories/new) when available. If disabled, request a private contact from a maintainer in an issue without disclosing the vulnerability.

Include the commit, operating system, impact and minimal steps using dummy data. Remove credentials, browser callback URLs, private chats, audio and photos. If a credential was exposed, revoke it with the provider.

This project is in preview. Please reproduce against current main when safe. Relevant boundaries include the Electron preload bridge, OAuth callbacks, credential storage, media capture and Hermes tool execution.
