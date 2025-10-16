/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * This script is injected into the page context of youtube.com to intercept
 * network requests for video captions (subtitles). It uses monkey-patching
 * on `window.fetch` and `XMLHttpRequest` to inspect requests.
 *
 * When a caption request is detected, it captures the response and forwards
 * the data to the content script via a custom DOM event.
 */
(() => {
  try {
    /**
     * Checks if a given URL is a caption request for the currently playing video.
     * It compares the 'v' parameter from the page's URL with the one in the request URL.
     * @param {string} requestUrl The URL of the network request.
     * @returns {boolean} True if the URL is for the current video's captions.
     */
    const isUrlForCurrentVideo = (requestUrl) => {
      try {
        const pageVideoId = new URLSearchParams(window.location.search).get('v');
        if (!pageVideoId) {
          return false;
        }
        const requestVideoId = new URLSearchParams(new URL(requestUrl).search).get('v');
        return pageVideoId === requestVideoId;
      } catch (error) {
        return false; // Error parsing URL, assume it's not a match.
      }
    };

    /**
     * Normalizes different header formats (Headers object, array of arrays, plain object)
     * into a simple key-value object.
     * @param {Headers | [string, string][] | object} headers The headers to normalize.
     * @returns {object} A plain object of headers.
     */
    const normalizeHeaders = (headers) => {
      const normalized = {};
      if (!headers) {
        return normalized;
      }
      try {
        if (headers instanceof Headers) {
          for (const [key, value] of headers.entries()) {
            normalized[key] = value;
          }
        } else if (typeof headers === 'object') {
          if (Array.isArray(headers)) {
            headers.forEach(header => {
              if (Array.isArray(header) && header.length >= 2) {
                normalized[header[0]] = header[1];
              }
            });
          } else {
            Object.keys(headers).forEach(key => normalized[key] = headers[key]);
          }
        }
      } catch (error) {
        // Ignore header parsing errors.
      }
      return normalized;
    };

    /**
     * Dispatches a custom event with the captured subtitle data. This is the
     * communication channel from the page context to the content script.
     * @param {object} detail The data payload for the event.
     */
    const dispatchSubtitleEvent = (detail) => {
      try {
        window.dispatchEvent(new CustomEvent('subtitleCaptured', { detail }));
      } catch (e) {
        // Fallback for environments where window.dispatchEvent might fail.
        document.dispatchEvent(new CustomEvent('subtitleCaptured', { detail }));
      }
    };

    /**
     * Creates a standardized data object for the captured subtitle and dispatches it.
     * It also attempts to parse the content as XML or JSON.
     * @param {string} url - The URL of the request.
     * @param {number} status - The HTTP status code.
     * @param {string} statusText - The HTTP status text.
     * @param {object} headers - The request headers.
     * @param {string | null} content - The response body text.
     */
    const reportCapture = (url, status, statusText, headers, content) => {
      const trimmedContent = (content || '').trim();
      const payload = {
        url,
        status,
        statusText,
        timestamp: Date.now(),
        headers: headers || {},
        type: 'youtube_subtitle',
      };

      if (trimmedContent.startsWith('<')) {
        payload.format = 'xml';
        payload.content = trimmedContent;
      } else if (trimmedContent.startsWith('{') || trimmedContent.startsWith('[')) {
        payload.format = 'json';
        try {
          payload.content = JSON.parse(trimmedContent);
        } catch (err) {
          payload.content = trimmedContent;
          payload.parseError = err.message;
        }
      } else {
        payload.format = 'unknown';
        payload.content = content;
      }
      dispatchSubtitleEvent(payload);
    };

    // --- Monkey-patch `window.fetch` ---
    const originalFetch = window.fetch;
    window.fetch = function(input, init) {
      let requestUrl;
      try {
        requestUrl = typeof input === 'string' ? input : (input && typeof input.url === 'string' ? input.url : String(input));
        requestUrl = new URL(requestUrl, location.href).href;
      } catch (e) {
        requestUrl = '';
      }

      const promise = originalFetch.apply(this, arguments);
      const lowerCaseUrl = (requestUrl || '').toLowerCase();

      // Check if it's a subtitle request URL and for the correct video.
      if ((lowerCaseUrl.includes('/api/timedtext') || lowerCaseUrl.includes('/timedtext')) && isUrlForCurrentVideo(requestUrl)) {
        const requestHeaders = normalizeHeaders(init && init.headers);

        promise.then(response => {
          try {
            // Clone the response to read its body without consuming it.
            response.clone().text().then(body => {
              reportCapture(requestUrl, response.status, response.statusText, requestHeaders, body);
            }).catch(() => {
              reportCapture(requestUrl, response.status, response.statusText, requestHeaders, null);
            });
          } catch (e) {
            reportCapture(requestUrl, response.status, response.statusText, requestHeaders, null);
          }
          return response; // Return the original response to the caller.
        }).catch(error => {
          // Report fetch errors (e.g., network failure).
          reportCapture(requestUrl, 0, String(error && error.message), requestHeaders, null);
          throw error; // Re-throw the error.
        });
      }
      return promise;
    };

    // --- Monkey-patch `XMLHttpRequest` ---
    const originalXhrOpen = XMLHttpRequest.prototype.open;
    const originalXhrSend = XMLHttpRequest.prototype.send;
    const originalXhrSetRequestHeader = XMLHttpRequest.prototype.setRequestHeader;

    XMLHttpRequest.prototype.open = function(method, url, ...args) {
      try {
        this._sc_sub_url = typeof url === 'string' ? new URL(url, location.href).href : url;
        const lowerCaseUrl = (this._sc_sub_url || '').toLowerCase();
        this._sc_is_sub = typeof this._sc_sub_url === 'string' &&
          (lowerCaseUrl.includes('/api/timedtext') || lowerCaseUrl.includes('/timedtext')) &&
          isUrlForCurrentVideo(this._sc_sub_url);
        this._sc_headers = {}; // Reset headers for this request.
      } catch (e) {
        this._sc_is_sub = false;
        this._sc_sub_url = url;
        this._sc_headers = {};
      }
      return originalXhrOpen.apply(this, [method, url, ...args]);
    };

    XMLHttpRequest.prototype.setRequestHeader = function(header, value) {
      try {
        if (this._sc_is_sub) {
          this._sc_headers[header] = value;
        }
      } catch (e) {
        // Ignore errors.
      }
      return originalXhrSetRequestHeader.apply(this, [header, value]);
    };

    XMLHttpRequest.prototype.send = function(...args) {
      if (this._sc_is_sub) {
        this.addEventListener('load', () => {
          try {
            let responseText = null;
            try {
              responseText = this.responseText;
            } catch (e) {
              responseText = null;
            }
            // Sometimes response is not in responseText (e.g., for arraybuffers).
            if (responseText == null && this.response) {
              try {
                responseText = JSON.stringify(this.response);
              } catch (e) {
                responseText = String(this.response);
              }
            }
            reportCapture(this._sc_sub_url, this.status, this.statusText, this._sc_headers, responseText);
          } catch (e) {
            reportCapture(this._sc_sub_url, this.status || 0, this.statusText || '', this._sc_headers, null);
          }
        });

        this.addEventListener('error', () => {
          reportCapture(this._sc_sub_url, 0, 'XHR_ERROR', this._sc_headers, null);
        });

        this.addEventListener('timeout', () => {
          reportCapture(this._sc_sub_url, 0, 'XHR_TIMEOUT', this._sc_headers, null);
        });
      }
      return originalXhrSend.apply(this, args);
    };

    console.log('[Injected subtitle hook] active (page context).');

  } catch (error) {
    console.error('[Injected subtitle hook] failed to initialize:', error);
  }
})();
