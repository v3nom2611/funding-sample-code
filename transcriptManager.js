// This utility manages "Approach 2" (network interception) for capturing transcripts.

let isInitialized = false;

/**
 * Decodes HTML entities from a string.
 * @param {string} html The string containing HTML entities.
 * @returns {string} The decoded string.
 */
function decodeHtmlEntities(html) {
    const ta = document.createElement("textarea");
    ta.innerHTML = html;
    return ta.value;
}


/**
 * REVISED: Processes the raw word-timed JSON from YouTube into a seamless array
 * of complete sentences. This new logic iterates through caption events, grouping words
 * into sentences that are finalized by punctuation, natural pauses in speech, or
 * a max duration limit.
 * @param {object} rawJson The raw JSON content from the YouTube API.
 * @returns {Array<object>} The processed array of sentence data.
 */
function processTranscriptIntoSentences(rawJson) {
  if (!rawJson || !rawJson.events) return [];

  const sentences = [];
  let currentSentenceWords = [];
  const PAUSE_THRESHOLD_MS = 1200;
  const MAX_DURATION_MS = 5000; // 10 seconds

  const finalizeSentence = (words) => {
    if (words.length === 0) return;

    const wordsWithTiming = words.map((word, index, arr) => {
      const nextWord = arr[index + 1];
      return {
        ...word,
        endMs: nextWord ? nextWord.startMs : word.startMs + 500,
      };
    });

    const firstWord = wordsWithTiming[0];
    const lastWord = wordsWithTiming[wordsWithTiming.length - 1];
    const lastWordEvent = rawJson.events[lastWord.eventIndex];

    if (lastWordEvent) {
        const naturalEventEndMs = lastWordEvent.tStartMs + (lastWordEvent.dDurationMs || 500);
        lastWord.endMs = Math.min(lastWord.endMs, naturalEventEndMs);
    }

    sentences.push({
      id: sentences.length,
      fullText: words.map(w => w.text).join(' '),
      startMs: firstWord.startMs,
      endMs: lastWord.endMs,
      words: wordsWithTiming,
    });
  };

  rawJson.events.forEach((event, eventIndex) => {
    if (!event.segs) return;

    for (const seg of event.segs) {
      const decodedText = decodeHtmlEntities(seg.utf8);
      const wordText = decodedText
        .replace(/<[^>]+>|♪/gi, " ")
        .replace(/\s+/g, ' ')
        .trim();
      
      if (!wordText) continue;

      const word = {
        text: wordText,
        startMs: event.tStartMs + (seg.tOffsetMs || 0),
        eventIndex,
      };

      currentSentenceWords.push(word);

      let isTooLong = false;
      if (currentSentenceWords.length > 1) {
          const sentenceDuration = word.startMs - currentSentenceWords[0].startMs;
          if (sentenceDuration > MAX_DURATION_MS) {
              isTooLong = true;
          }
      }

      if (/[.?!]$/.test(wordText) || isTooLong) {
        finalizeSentence(currentSentenceWords);
        currentSentenceWords = [];
      }
    }

    const nextEvent = rawJson.events[eventIndex + 1];
    if (nextEvent) {
      const eventEndMs = event.tStartMs + (event.dDurationMs || 0);
      const pauseDuration = nextEvent.tStartMs - eventEndMs;

      if (pauseDuration > PAUSE_THRESHOLD_MS && currentSentenceWords.length > 0) {
        finalizeSentence(currentSentenceWords);
        currentSentenceWords = [];
      }
    }
  });

  finalizeSentence(currentSentenceWords);

  return sentences;
}


const Approach2 = {
  /**
   * Sets up the one-time infrastructure for Approach 2. To be called once from index.jsx.
   * It injects the listener script for network interception.
   */
  initialize() {
    if (isInitialized) return;
    isInitialized = true;

    const script = document.createElement('script');
    script.src = chrome.runtime.getURL('injected.js');
    script.onload = function () { this.remove(); };
    (document.head || document.documentElement).appendChild(script);
    console.log('[Transcript Manager] Injected listener script for Approach 2.');
  },

  /**
   * Proactively triggers the network request for captions by clicking the native CC button.
   * It uses a polling mechanism to wait for ads to finish before acting.
   */
  trigger() {
    let hasTriggered = false;
    const player = document.querySelector('.html5-video-player');
    if (!player) {
      console.log('[Transcript Manager] Player not found for trigger.');
      return;
    }

    const attemptTrigger = () => {
      const adIsShowing = player.classList.contains('ad-showing') || player.querySelector('.ytp-ad-player-overlay-instream-info');
      
      if (adIsShowing) {
        console.log('[Transcript Manager] Ad is active, will re-check shortly...');
        return; 
      }
      
      const nativeCCButton = player.querySelector('.ytp-subtitles-button');
      if (nativeCCButton && nativeCCButton.getAttribute('aria-pressed') !== 'true') {
        console.log('[Transcript Manager] No ad detected. Proactively clicking native CC button ON.');
        nativeCCButton.click();
        hasTriggered = true;

        setTimeout(() => {
          const currentButton = player.querySelector('.ytp-subtitles-button');
          if (currentButton && currentButton.getAttribute('aria-pressed') === 'true') {
            console.log('[Transcript Manager] Toggling native CC button OFF again for better UX.');
            currentButton.click();
          }
        }, 250);

      } else if (nativeCCButton && nativeCCButton.getAttribute('aria-pressed') === 'true') {
        console.log('[Transcript Manager] Native CC button is already active.');
        hasTriggered = true;
      }
    };

    const monitorInterval = setInterval(() => {
      if (hasTriggered) {
        clearInterval(monitorInterval);
        return;
      }
      attemptTrigger();
    }, 500);

    setTimeout(() => {
      if (!hasTriggered) {
        console.warn('[Transcript Manager] Trigger monitor timed out.');
        clearInterval(monitorInterval);
      }
    }, 30000);
  },

  /**
   * Triggers a caption request and returns a promise that resolves with the
   * fully processed, sentence-based transcript data, or rejects on timeout.
   * @param {number} timeout - Milliseconds to wait before timing out.
   * @returns {Promise<Array<object>>} A promise that resolves with the sentence transcript array.
   */
  waitForCapture(timeout = 10000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        window.removeEventListener('subtitleCaptured', listener);
        reject(new Error(`[Transcript Manager] Approach 2 timed out after ${timeout}ms.`));
      }, timeout);

      const listener = (event) => {
        clearTimeout(timer);
        const detail = event.detail;
        
        if (detail && detail.format === 'json' && detail.content) {
          const processedData = processTranscriptIntoSentences(detail.content);
          console.log('--- [Approach 2 Processed Sentences] ---', processedData);
          resolve(processedData);
        } else {
          console.warn('[Transcript Manager] Captured data is not in the expected word-timed JSON format.', detail);
          resolve([]); 
        }
      };
      
      window.addEventListener('subtitleCaptured', listener, { once: true });
      this.trigger();
   });
  },
};

export default Approach2;