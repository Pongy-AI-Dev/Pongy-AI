PongX 0.1.1

PongX is a local terminal coding assistant connected to your Pongy AI account.

REQUIREMENTS
Windows 10 or Windows 11
Node.js 22 or newer
An active Pongy AI account

INSTALLATION
1. Extract the PongX archive into a folder you can access.
2. Right-click Install-PongX.ps1 and choose Run with PowerShell. Alternatively, open PowerShell in the extracted folder and run:
   powershell -ExecutionPolicy Bypass -File .\Install-PongX.ps1
3. Close the terminal and open a new terminal window.

FIRST LAUNCH
Run:
   pongx login

PongX signs in directly with Pongy. After your confirmation, it can create a Pongy API key and encrypt it with Windows DPAPI for your Windows account. Your password is not saved. If an API key already exists, PongX warns before rotating it because rotation invalidates other integrations.

OPEN A PROJECT
Run:
   pongx open "C:\path\to\project"

You can also open the current folder:
   cd C:\path\to\project
   pongx open .

COMMANDS
/open FOLDER       Select the workspace.
/new FOLDER        Create a project folder in the current directory.
/files             List readable project files.
/read FILE         Add a text file to the AI context.
/undo              Revert the last applied file change set.
/test              Run only the existing npm test and npm run check scripts after confirmation.
/clear             Clear chat and selected file context.
/help              Show the command list.
/quit              Exit PongX.

SAFETY AND DATA
PongX works only inside the folder you select. It skips credentials, .env files, Git internals, dependencies and symbolic links. The assistant does not execute arbitrary shell commands. The /test command runs only the selected project's existing npm test and npm run check scripts after explicit confirmation. Every proposed file change is previewed and requires your approval. Before writing, PongX creates a backup outside the project; use /undo to revert the last change set.

The API key is never written into the project folder. On Windows it is encrypted with DPAPI and can only be decrypted by the same Windows user account. Sign-in and API requests require HTTPS. HTTP is allowed only for localhost development, and credential-bearing requests reject redirects. The pongx logout command removes the local encrypted credential. Revoke the server-side key separately in Pongy settings when you no longer need it.

ENVIRONMENT OVERRIDES
PONGY_ORIGIN       Pongy website origin. Default: https://pongy-ai.devs.surf
PONGY_API_KEY      Use an existing Pongy API key for this process.
PONGY_API_ORIGIN   Optional HTTPS origin for a separately hosted Pongy API. Defaults to PONGY_ORIGIN.
PONGY_API_ENDPOINT Optional /v1/chat/completions endpoint. Its origin must match PONGY_API_ORIGIN or PONGY_ORIGIN.
