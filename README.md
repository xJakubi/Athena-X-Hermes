# Athena X Hermes

A heavily modified version of [Hermes Agent](https://github.com/NousResearch/hermes-agent) by Nous Research, with its own desktop look and extra features. It is based on Hermes **v1.1.2**.

> [!NOTE]
> This is a personal, unofficial project. It is not made, endorsed or supported by Nous Research. For the original app, its installers and its documentation, see [README-HERMES.md](README-HERMES.md).

## What is different

**Look**
- Black, silver and ice-blue theme with liquid metal, drawn on the GPU and driven by springs
- A message box that turns into liquid metal while the agent works, with small live windows for its tools and subagents
- A picture, colour and outline of its own for every agent, so you can tell them apart at a glance
- A small robot companion that reacts to what the app is really doing (it can be switched off)

**Features**
- **Images page:** make and edit images with your own Azure `gpt-image` deployment, with live previews behind frosted glass. The same model can be used by every agent in a chat.
- **Usage page:** plan limits and spending for Claude and GitHub Copilot
- **Claude Code import:** bring your Claude Code chats into Hermes
- **Azure chat models:** connect your own Azure deployments from one form
- **Local models with a start button:** every custom model that runs on your computer gets Start and Stop in the model list, with a percentage while it loads. Give it the file or command you start it with, once. Works with vLLM, llama.cpp, Ollama, a script of your own, and inside WSL. Models that Hermes downloads and runs itself have the button without any setup.
- **Skill switches:** turn skill packs on or off for a single chat
- **Profile page:** an activity calendar and a card that tells agents how you like to work
- A shorter model list that shows the newest models first

## Run it from source

There are no ready-made installers for this version. The install commands in [README-HERMES.md](README-HERMES.md) install the original Hermes, not this one.

You need Git, Node.js 26 or newer, and the exact pnpm version pinned in `pm/lock.json` (the repo refuses any other).

```bash
git clone https://github.com/xJakubi/Athena-X-Hermes.git
cd Athena-X-Hermes
pnpm install
cd apps/desktop
pnpm run dev
```

More about development and building is in [apps/desktop/README.md](apps/desktop/README.md) and [apps/desktop/BUILDING.md](apps/desktop/BUILDING.md).

It is developed and used on Windows 11. Other systems are untested.

> [!WARNING]
> By default this opens the same data folder as an installed Hermes. Make a backup first, or set `HERMES_HOME` to an empty folder to try it out.

## License

[MIT](LICENSE), like the original. Hermes Agent is Copyright (c) 2025 Nous Research. The Geist fonts are under the [SIL Open Font License](apps/desktop/public/licenses/fonts/Geist-OFL.txt).
