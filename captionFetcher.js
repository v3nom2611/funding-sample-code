// --- Approach 1: Fetch from initial player data ---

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
 * REVISED: Transforms a simple transcript (line-level timing) from Approach 1
 * into a stable, sentence-based format. This function groups consecutive lines
 * into full sentences based on punctuation, pauses, or a max duration, preventing
 * run-on sentences.
 * @param {Array} transcript - The simple transcript array from the API.
 * @returns {Array} The new transcript array with sentence-level timing.
 */
function transformSimpleTranscript(transcript) {
  if (!transcript || transcript.length === 0) return [];

  const sentences = [];
  let currentSentenceParts = [];
  let sentenceStartIndex = -1;
  const PAUSE_THRESHOLD_S = 1.2; // 1.2 seconds
  const MAX_DURATION_S = 10;     // 10 seconds

  transcript.forEach((line, index) => {
    const decodedText = decodeHtmlEntities(line.text);
    const cleanText = decodedText
      .replace(/<[^>]+>|♪/gi, " ") // Clean only HTML tags and notes
      .replace(/(\r\n|\n|\r)/gm, " ")
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) return; // Skip lines that are empty after cleaning

    if (sentenceStartIndex === -1) {
      sentenceStartIndex = index;
    }
    
    currentSentenceParts.push(cleanText);

    const isPunctuationEnd = /[.?!]$/.test(cleanText);
    const isLastLine = index === transcript.length - 1;
    
    let isSignificantPause = false;
    const nextLine = transcript[index + 1];
    if (nextLine) {
        // End of current line is its start + duration.
        const lineEnd = line.start + (line.duration || 1.0); // Use 1s duration if not provided
        const pauseDuration = nextLine.start - lineEnd;
        if (pauseDuration > PAUSE_THRESHOLD_S) {
            isSignificantPause = true;
        }
    }
    
    let isTooLong = false;
    const sentenceStartLine = transcript[sentenceStartIndex];
    if (sentenceStartLine) {
        const sentenceDuration = (line.start + (line.duration || 1.0)) - sentenceStartLine.start;
        if (sentenceDuration > MAX_DURATION_S) {
            isTooLong = true;
        }
    }

    // Finalize the sentence if it ends with punctuation, it's the last line, there's a long pause, OR it's too long.
    if ((isPunctuationEnd || isLastLine || isSignificantPause || isTooLong) && sentenceStartIndex !== -1) {
      const firstLine = transcript[sentenceStartIndex];
      const lastLine = line;

      const startMs = Math.round(firstLine.start * 1000);
      const endMs = Math.round((lastLine.start + (lastLine.duration || 1)) * 1000);
      
      const fullText = currentSentenceParts.join(' ');

      if (fullText && endMs > startMs) {
        sentences.push({
          id: sentences.length,
          fullText: fullText,
          startMs: startMs,
          endMs: endMs,
          words: [], // No word-level timing available for Approach 1
        });
      }

      // Reset for the next sentence
      currentSentenceParts = [];
      sentenceStartIndex = -1;
    }
  });

  return sentences;
}


async function fetchTranscriptFromPlayerData(videoId) {
    const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
    try {
        const html = await fetch(watchUrl).then(res => res.text());

        // Extract INNERTUBE_API_KEY
        const keyMatch = html.match(/"INNERTUBE_API_KEY":"([a-zA-Z0-9_-]+)"/);
        if (!keyMatch) throw new Error("Cannot find INNERTUBE_API_KEY");
        const apiKey = keyMatch[1];

        // Get Innertube data
        const body = {
            context: {
                client: {
                    clientName: "WEB",
                    clientVersion: "2.20201021.03.00"
                }
            },
            videoId
        };

        const innertubeData = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${apiKey}`, {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "Content-Type": "application/json" }
        }).then(res => res.json());

        const captions = innertubeData?.captions?.playerCaptionsTracklistRenderer;
        if (!captions || !captions.captionTracks) throw new Error("Transcripts disabled for this video.");
        
        const tracks = captions.captionTracks;
        const transcript = [];

        if (tracks && tracks.length > 0) {
            const bestTrack = tracks.find(t => t.vssId && !t.vssId.startsWith('a.')) || tracks[0];

            if (bestTrack) {
                console.log(`[Caption Fetcher] Selected best track: ${bestTrack.languageCode} (${bestTrack.vssId})`);
                try {
                    const trackUrl = bestTrack.baseUrl.replace("&fmt=srv3", "");
                    const xmlText = await fetch(trackUrl).then(res => res.text());
                    const parser = new DOMParser();
                    const xml = parser.parseFromString(xmlText, "text/xml");

                    if (xml.getElementsByTagName("parsererror").length || !xml.querySelector("transcript")) {
                        console.warn(`[Caption Fetcher] Selected track has invalid or non-transcript XML: ${bestTrack.baseUrl}`);
                    } else {
                        xml.querySelectorAll("text").forEach(el => {
                            const textContent = el.textContent ? el.textContent.trim() : '';
                            if (textContent) {
                                transcript.push({
                                    text: el.textContent,
                                    start: parseFloat(el.getAttribute("start")),
                                    duration: parseFloat(el.getAttribute("dur") || "0")
                                });
                            }
                        });
                    }
                } catch (error) {
                    console.error(`[Caption Fetcher] Error fetching selected track URL: ${bestTrack.baseUrl}`, error);
                }
            }
        }
        
        transcript.sort((a, b) => a.start - b.start);
        return transcript;

    } catch (error) {
        console.error("[Caption Fetcher] Error in Approach 1:", error);
        return []; // Return empty array on failure
    }
}


/**
 * Fetches the video transcript using Approach 1 (API Scraping) and transforms
 * it into the new rich, word-timed data format.
 * @param {string} videoId The YouTube video ID.
 * @returns {Promise<Array>} A promise that resolves to the rich transcript array.
 */
export async function fetchVideoTranscript(videoId) {
    console.log('[Caption Fetcher] Running Approach 1 (API Scraping).');
    const transcript = await fetchTranscriptFromPlayerData(videoId);
    
    console.log('--- [Approach 1 Raw Result] ---', transcript);

    const transformedTranscript = transformSimpleTranscript(transcript);

    if (transformedTranscript && transformedTranscript.length > 0) {
        console.log('[Caption Fetcher] Successfully fetched and transformed transcript using Approach 1.');
        console.log('--- [Approach 1 Transformed Result] ---', transformedTranscript);
    } else {
        console.warn('[Caption Fetcher] Approach 1 failed to fetch a transcript.');
    }

    return transformedTranscript;
}