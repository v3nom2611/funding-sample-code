import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import Approach2 from './transcriptManager.js';

console.log('[Custom CC] Content script loaded.');
Approach2.initialize(); // Eagerly set up the listener infrastructure for Approach 2.

const ROOT_ID = 'youtube-custom-caption-extension-root';

// Function to initialize the app
const init = () => {
  // Idempotency Check: Make sure we only run once
  if (document.getElementById(ROOT_ID)) {
    console.log('[Custom CC] Root element already exists. Skipping init.');
    return;
  }

  // Find the main video player container
  const playerContainer = document.querySelector('.html5-video-player');
  if (playerContainer) {
    console.log('[Custom CC] YouTube player found. Initializing app.');
    const rootEl = document.createElement('div');
    rootEl.id = ROOT_ID;
    playerContainer.appendChild(rootEl); // Inject into the player

    const root = ReactDOM.createRoot(rootEl);
    root.render(<App />);
  } else {
    console.log('[Custom CC] YouTube player not found yet.');
  }
};

// YouTube is a Single Page App (SPA), so we need to be clever.
// We can't just run the script once. We need to check if the player exists.
const observer = new MutationObserver((mutations, obs) => {
  if (document.querySelector('.html5-video-player') && !document.getElementById(ROOT_ID)) {
    init();
    // Once we've initialized, we don't need to observe anymore for this page load
    // but in a SPA, we might need to re-run this on a soft navigation,
    // so we'll leave it running, but the idempotency check in init() will prevent re-injection.
  }
});

observer.observe(document.body, {
  childList: true,
  subtree: true
});