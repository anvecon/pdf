# Security policy

## Reporting a vulnerability

Please report security issues privately by e-mail to **contact@anvecon.com**, not in a public
issue. Include the Anvecon PDF version, your Windows version, the steps to reproduce and, if
possible, a sample file that triggers the problem (no real documents with personal data).

You will get an answer within a few working days. Once a fix is released, the issue can be
disclosed, with credit to you if you wish.

## Supported versions

Only the latest release receives security fixes. Please update before reporting.

## Scope

Anvecon PDF opens untrusted PDF files, so issues in how it parses, renders or saves PDFs,
in the preload bridge between the window and the main process, and in the network scanner
client are in scope. The renderer runs with `contextIsolation`, `sandbox` and without Node
integration; a way around these is a security issue.
