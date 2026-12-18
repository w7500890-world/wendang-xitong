# Getting started

## Welcome to [灵VAI](https://lingv.ai/)

Welcome to **[灵VAI](https://lingv.ai/)**! This guide shows you how to connect your local AI coding tools (agents) to the platform in a few minutes.

> **New user offer:** Enter the promo code `C12CAB912A3FF53C` when you sign up, or use the **[registration link](https://lingv.ai/register?promo=C12CAB912A3FF53C)** to fill it in automatically.

# Connecting to models

## Download and install CC Switch

Use **CC Switch** and the platform's **Import to CCS** feature to connect your local agent in four steps.

Download the installer for your operating system from either of these sources:

* **Official website (recommended):** [CC Switch](https://ccswitch.io/)
* **GitHub Releases:** [Download the latest CC Switch release](https://github.com/farion1231/cc-switch/releases)

**Installation instructions:**

* **Windows:** Run the `.msi` or `.exe` installer. If Windows displays a security warning, verify the source and publisher before proceeding.
* **macOS:** Download the `.dmg` for your processor (`arm64` for Apple Silicon or `x64` for Intel), drag the app to Applications, and launch it.

> **Important:** Launch CC Switch at least once after installation to register the `ccswitch://` protocol. Otherwise, **Import to CCS** won't open the app.

## Set up your agent in four steps

Before you begin, **sign in to your account** and make sure CC Switch is running.

### Step 1: Prepare the agent in CC Switch

Select **Apps** in the lower-left corner of CC Switch. Find the tool you want, select **Install**, then turn on its switch in the sidebar.

### Step 2: Create an API key on the platform

Create an API key in the dashboard and select the appropriate platform group. To use one key with multiple agents, enable **Smart Routing**.

### Step 3: Import your configuration into CC Switch

Select **Import to CCS** in the confirmation dialog or the API key list. Allow the browser to open CC Switch, select the target app and model, and confirm. The API endpoint and balance information are filled in automatically.

### Step 4: Enable the configuration and start working

In CC Switch, select **Enable** to activate the configuration. **Open a new terminal window** and run your tool's command, such as `claude` or `codex`. You can review subsequent usage under **Usage Records**.

> **Tip:** Whenever you switch providers or edit a configuration in CC Switch, open a new terminal before starting your tool so it picks up the latest settings.

## Frequently asked questions

* **Nothing happens when I select Import to CCS.**
  Make sure CC Switch is installed and has been launched at least once. If the browser blocked the prompt, use the icon on the right side of the address bar to allow the external app to open.
* **Why do I see a model not found or permission denied error?**
  Check that the platform group selected for the API key in Step 2 supports the model your tool uses. Alternatively, enable **Smart Routing** and try again.
