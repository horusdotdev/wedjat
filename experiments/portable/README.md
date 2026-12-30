# Portable executable experiment

Run `vp run test:portable` from the workspace with Bun and Vite+ installed. The probe builds a React page with Vite+, embeds it into a Bun executable and starts that executable twice. The first run reads trusted JavaScript from stdin and writes SQLite. The second runs a file and retrieves the same row. The harness inspects the embedded HTML and JavaScript, and removes its temporary files.

Passed on macOS arm64 with Bun 1.5.0 and Vite+ 1.11.1 on 2026-12-30. The probe uses an empty PATH, temporary working and home directories and a read-only install directory on a development machine. It does not claim verification on a machine that has never had a runtime installed. Use the release checks on every target before distribution.

The application uses the same script runner and asset mechanism. After building, `vp run test:runtime` exercises real owner startup, HTTP retrieval, concurrent session isolation and persistent data in the compiled application.
