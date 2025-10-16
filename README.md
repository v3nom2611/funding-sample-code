# YouTube Caption Logger Extension

A browser extension that monitors YouTube video captions and logs them to the developer console when available. It injects a small status indicator onto the YouTube page.

## Project Structure

- `App.jsx`: The main React component that handles caption detection and observation.
- `index.jsx`: The entry point for the React application, which gets compiled into `contentscript.js`.
- `contentscript.js`: **This is a generated file.** You must run `npm run build` to create it. Do not edit it directly.
- `background.js`: The extension's service worker, responsible for browser-level events.
- `manifest.json`: The Chrome extension manifest file.
- `webpack.config.js`: Webpack configuration for building the extension from source.
- `package.json`: Project dependencies and build scripts.

## Setup & Installation

### 1. Install Dependencies

You need to have [Node.js](https://nodejs.org/) and `npm` installed. Open your terminal in the project root and run:

```bash
npm install
```

### 2. Build the Extension

To build the extension, you must run the following command. This will compile `index.jsx` into the `contentscript.js` file in the project's **root directory**.

```bash
npm run build
```

For development, you can use the `watch` command to automatically rebuild the extension whenever you make changes to the source files:

```bash
npm run watch
```

### 3. Load the Extension in Chrome

1.  Open Google Chrome and navigate to `chrome://extensions`.
2.  Enable "Developer mode" by toggling the switch in the top-right corner.
3.  Click on the "Load unpacked" button.
4.  Select the project's **root folder** (the one containing `manifest.json` and the generated `contentscript.js`).

The extension should now be installed and active. After making code changes (while `npm run watch` is running), you must click the "Reload" button for the extension on the `chrome://extensions` page to see your changes.

### Troubleshooting

**Error: "Could not load JavaScript 'contentscript.js'" or "Could not load manifest"**

This error typically means the build process has not been run. You **must** run `npm run build` or `npm run watch` in your terminal before loading the extension. This command generates the `contentscript.js` file in the project root, which Chrome needs to load the extension.

## How to Use

1.  Navigate to any video on [youtube.com](https://www.youtube.com).
2.  The custom caption buttons will appear in the player's control bar.
3.  Use the "CC" button to toggle the dual captions and the "Globe" button to configure languages.
