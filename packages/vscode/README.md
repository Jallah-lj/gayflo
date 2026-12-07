# Gayflo for VS Code

- **Upload on save.** In a folder linked to a Gayflo project (`.gayflo/project.json`), saving a file uploads it. The preview rebuilds.
- **Build errors as Problems.** Compile errors from the last build show up in the Problems panel at the right line. The status bar shows the build state.
- **App logs.** *Gayflo: Show app logs* prints the console and network logs your running app produced (while the project is open in the Gayflo workbench).
- **Gayflo tools for Copilot.** The extension registers the Gayflo MCP server, so Copilot agent mode can list projects, read and edit files, rebuild and read logs, limited by your key's scopes.

## Set up

1. In Gayflo, open **Connect tools** and create a key. Pick only what you need and only the project you will use.
2. In VS Code run **Gayflo: Save API key** and paste it. It goes into your system keychain, not into settings or files.
3. Open your project's folder and run **Gayflo: Link this folder to a project**.

If you have already run `gayflo login` in a terminal, the extension uses that key until you save a different one here.

## Safety

- The extension only runs in a trusted folder: it uploads that folder's files to your Gayflo server.
- It never uploads hidden files, `node_modules`, build output, or files over 2 MB.
- Revoke a key in Gayflo and the extension and the MCP server stop working within seconds.
