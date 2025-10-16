

import React, { useState, useEffect, useRef, useLayoutEffect, useMemo } from 'react';
import ReactDOM from 'react-dom';
import './style.css';
import Approach2 from './transcriptManager.js';
import { fetchVideoTranscript } from './captionFetcher.js';

// --- COMPREHENSIVE LANGUAGE LIST ---
// Generate a user-friendly language list from the provided codes.
const ALL_LANGUAGE_CODES = ["af", "am", "an", "ar", "ast", "az", "be", "bg", "bn", "br", "bs", "ca", "ckb", "co", "cs", "cy", "da", "de", "el", "en", "eo", "es", "et", "eu", "fa", "fi", "fil", "fo", "fr", "fy", "ga", "gd", "gl", "gn", "gu", "ha", "haw", "he", "hi", "hr", "hu", "hy", "ia", "id", "is", "it", "ja", "ka", "kk", "km", "kn", "ko", "ku", "ky", "la", "ln", "lo", "lt", "lv", "mk", "ml", "mn", "mo", "mr", "ms", "mt", "nb", "ne", "nl", "nn", "no", "oc", "om", "or", "pa", "pl", "ps", "pt", "qu", "rm", "ro", "ru", "sd", "sh", "si", "sk", "sl", "sn", "so", "sq", "sr", "st", "su", "sv", "sw", "ta", "te", "tg", "th", "ti", "tk", "to", "tr", "tt", "tw", "ug", "uk", "ur", "uz", "vi", "wa", "xh", "yi", "yo", "zh", "zu"];
const generateLanguageList = () => {
  const languageNames = new Intl.DisplayNames(['en'], { type: 'language' });
  const languages = {};
  for (const code of ALL_LANGUAGE_CODES) {
    try {
      // Capitalize the first letter of the language name
      const name = languageNames.of(code);
      languages[code] = name.charAt(0).toUpperCase() + name.slice(1);
    } catch (e) {
      // Ignore invalid or unsupported language codes
    }
  }
  // Add a default option for when language is same as source
  languages['default'] = "Original"; 
  return languages;
};
const AVAILABLE_LANGUAGES = generateLanguageList();
const SORTED_LANGUAGES = Object.entries(AVAILABLE_LANGUAGES).sort(([, a], [, b]) => a.localeCompare(b));


// === Start of Translating Text ===
async function translateAPI(text, targetLanguage, isDetect = false) {
  const filter = (normalText) => normalText.replaceAll(/<<(.*?)>>/gi, '<span class="styled_text">$1</span>');
  
  const defaultResponse = { raw: text, html: filter(text), detectedSource: null };
  if (!text || text.trim().length === 0) return { raw: "", html: "", detectedSource: null };
  if (targetLanguage === 'default' && !isDetect) return defaultResponse;
  
  const translateURL = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLanguage}&dt=t&q=${encodeURI(text)}`;
  
  try {
      const response = await fetch(translateURL);
      const data = await response.json();
      const translatedText = data[0].map(row => row[0]).join('');
      const detectedSource = data[2]; // Source language is at index 2
      return { raw: translatedText, html: filter(translatedText), detectedSource };
  } catch (e) {
      console.error("Translate API Error:", e);
      return defaultResponse; 
  }
}

async function translate(text, targetLanguage) {
  if (!text || text.trim().length === 0) return { raw: "", html: "" };
  const isDetect = targetLanguage === 'detect';
  if (isDetect) targetLanguage = 'en'; // Detect against English

  const cacheKey = `trans_auto_${targetLanguage}_${text}`;
  const cachedResult = await new Promise(resolve => {
      chrome.storage.local.get([cacheKey], function (result) {
          resolve(result[cacheKey]);
      });
  });

  if (cachedResult) {
      if (isDetect) return cachedResult.detectedSource;
      return cachedResult;
  }

  const translationResult = await translateAPI(text, targetLanguage, isDetect);

  // Don't cache detection-only results
  if (!isDetect) {
      await new Promise(resolve => {
          chrome.storage.local.set({ [cacheKey]: translationResult }, resolve);
      });
  }

  if (isDetect) return translationResult.detectedSource;
  return translationResult;
}

// === End of Translating Text ===

// --- REVISED: HIGH-PERFORMANCE KARAOKE EFFECT HOOK ---
// This hook manages the animation by toggling a class on the active word,
// which is more robust for multi-line text than manipulating a highlight div.
const useKaraokeEffect = ({ sentence, videoRef, isActive, isEnabled, isKaraoke }) => {
    const wordRefs = useRef([]);
    const animationFrameId = useRef(null);
    const lastWordIndex = useRef(-1);
  
    const words = useMemo(() => {
        return sentence ? sentence.words : [];
    }, [sentence]);
  
    useEffect(() => {
        wordRefs.current = wordRefs.current.slice(0, words.length);
    }, [words]);
  
    useEffect(() => {
      const animate = () => {
        if (!videoRef.current || !isEnabled || !isActive || !isKaraoke) {
          animationFrameId.current = requestAnimationFrame(animate);
          return;
        }
  
        const currentTimeMs = videoRef.current.currentTime * 1000;
        const currentWordIndex = words.findIndex(
          word => currentTimeMs >= word.startMs && currentTimeMs < word.endMs
        );
  
        if (currentWordIndex !== lastWordIndex.current) {
          // Update active text color (direct DOM manipulation for performance)
          if (lastWordIndex.current !== -1 && wordRefs.current[lastWordIndex.current]) {
            wordRefs.current[lastWordIndex.current].classList.remove('karaoke-active-word');
          }
          if (currentWordIndex !== -1 && wordRefs.current[currentWordIndex]) {
            wordRefs.current[currentWordIndex].classList.add('karaoke-active-word');
          }
          lastWordIndex.current = currentWordIndex;
        }
  
        animationFrameId.current = requestAnimationFrame(animate);
      };
  
      animationFrameId.current = requestAnimationFrame(animate);
  
      return () => {
        if (animationFrameId.current) {
          cancelAnimationFrame(animationFrameId.current);
        }
        if(lastWordIndex.current !==-1 && wordRefs.current[lastWordIndex.current]){
            wordRefs.current[lastWordIndex.current].classList.remove('karaoke-active-word');
        }
        lastWordIndex.current = -1;
      };
    }, [sentence, isActive, isEnabled, videoRef, isKaraoke, words]);
  
    return { wordRefs, words };
};


// --- REVISED: Caption Renderer using the new performance hook ---
const KaraokeCaptionRenderer = ({ sentence, videoRef, isActive, isEnabled, isKaraoke, ttsWordIndex, textToDisplay }) => {
    const hasWordTimings = sentence && sentence.words && sentence.words.length > 0;
    
    // The high-performance hook handles all the animation logic.
    const { wordRefs, words } = useKaraokeEffect({
        sentence: hasWordTimings ? sentence : null, // Only pass sentence data if we have it
        videoRef,
        isActive,
        isEnabled,
        isKaraoke,
    });
    
    if (!hasWordTimings || !isKaraoke) {
        return <div className="karaoke-wrapper">{textToDisplay}</div>;
    }

    return (
      <div className="karaoke-wrapper">
        <div className="karaoke-text">
          {words.map((word, index) => {
              const spanClass = (ttsWordIndex === index) ? 'tts-highlight' : '';
              return (
                <span
                  key={index}
                  ref={el => wordRefs.current[index] = el}
                  className={spanClass}
                >
                  {word.text + (index === words.length - 1 ? '' : ' ')}
                </span>
              );
          })}
        </div>
      </div>
    );
};


// --- SEARCHABLE DROPDOWN COMPONENT ---
const SearchableDropdown = ({ selectedValue, onSelect }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const dropdownRef = useRef(null);

  const filteredLanguages = SORTED_LANGUAGES.filter(([code, name]) => 
    name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    code.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const handleSelect = (code) => {
    onSelect(code);
    setIsOpen(false);
    setSearchTerm('');
  };

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div className="searchable-dropdown" ref={dropdownRef}>
      <button className="dropdown-selected" onClick={() => setIsOpen(!isOpen)}>
        {AVAILABLE_LANGUAGES[selectedValue] || 'Select Language'}
        <span className="dropdown-caret"></span>
      </button>
      {isOpen && (
        <div className="dropdown-panel">
          <input
            type="text"
            className="dropdown-search"
            placeholder="Search language..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            autoFocus
          />
          <ul className="dropdown-list">
            {filteredLanguages.map(([code, name]) => (
              <li key={code} onClick={() => handleSelect(code)}>
                {name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
};

// --- SVG ICON COMPONENTS ---
const GlobeIcon = () => (
  <svg height="100%" viewBox="0 0 24 24" width="100%" focusable="false" style={{ pointerEvents: 'none', display: 'block' }}>
      <path d="M12.87 15.07l-2.54-2.51.03-.03c1.74-1.94 2.98-4.17 3.71-6.53H17V4h-7V2H8v2H1v1.99h11.17C11.5 7.92 10.44 9.75 9 11.35 8.07 10.32 7.3 9.19 6.69 8h-2c.73 1.63 1.73 3.17 2.98 4.56l-5.09 5.02L4 19l5-5 3.11 3.11.76-2.04zM18.5 10h-2L12 22h2l1.12-3h4.75L21 22h2l-4.5-12zm-2.62 7l1.62-4.33L19.12 17h-3.24z"></path>
  </svg>
);

const CcIcon = () => (
  <svg height="100%" viewBox="0 0 24 24" width="100%" focusable="false" style={{ pointerEvents: 'none', display: 'block' }}>
      <path d="M19 4H5c-1.11 0-2 .9-2 2v12c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-8 7H9.5v-.5h-2v3h2v-.5H11v1c0 .55-.45 1-1 1H7c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1zm7 0h-1.5v-.5h-2v3h2v-.5H18v1c0 .55-.45 1-1 1h-3c-.55 0-1-.45-1-1v-4c0-.55.45-1 1-1h3c.55 0 1 .45 1 1v1z"></path>
  </svg>
);

const SpeakerIcon = () => (
    <svg height="100%" viewBox="0 0 24 24" width="100%" focusable="false">
        <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"></path>
    </svg>
);

const StopIcon = () => (
    <svg height="100%" viewBox="0 0 24 24" width="100%" focusable="false">
        <path d="M6 6h12v12H6z"></path>
    </svg>
);


const App = () => {
  const [isEnabled, setIsEnabled] = useState(false);
  const [targetLanguages, setTargetLanguages] = useState(null);
  const [translatedLines, setTranslatedLines] = useState({});
  const [buttonContainer, setButtonContainer] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [showNativeCaptions, setShowNativeCaptions] = useState(true);
  const [transcriptData, setTranscriptData] = useState([]);
  const [dataSource, setDataSource] = useState(null); // NEW: 'approach1' or 'approach2'
  const [initializationState, setInitializationState] = useState('pre-init');
  const [isAdPlaying, setIsAdPlaying] = useState(false);
  const [speakingState, setSpeakingState] = useState({ isSpeaking: false, lang: null, wordIndex: -1 });
  const [isTtsAvailable, setIsTtsAvailable] = useState(false);
  const [voiceMap, setVoiceMap] = useState({});
  const utteranceRef = useRef(null);
  const wordIndicesRef = useRef([]);
  const playerRef = useRef(null);
  const videoRef = useRef(null);
  const [videoId, setVideoId] = useState(null);
  const videoIdRef = useRef(videoId);
  const animationFrameId = useRef(null);
  const [activeSentenceIndex, setActiveSentenceIndex] = useState(-1);

  const sentenceData = transcriptData;

    useEffect(() => { videoIdRef.current = videoId; }, [videoId]);

    useEffect(() => {
        chrome.storage.local.get(['targetLanguages', 'showNativeCaptions'], (result) => {
            setTargetLanguages(result.targetLanguages || ['default', 'en']);
            setShowNativeCaptions(result.showNativeCaptions !== false);
        });
    }, []);

    useEffect(() => {
        if (targetLanguages) {
            chrome.storage.local.set({ targetLanguages, showNativeCaptions });
        }
    }, [targetLanguages, showNativeCaptions]);

  useEffect(() => {
    const PORTAL_HOST_ID = 'custom-cc-portal-host';
    const interval = setInterval(() => {
      const player = document.querySelector('.html5-video-player');
      const targetContainer = player?.querySelector('.ytp-right-controls');
      
      if (player) {
          playerRef.current = player;
          const videoElement = player.querySelector('.html5-main-video');
          if (videoElement) videoRef.current = videoElement;
      }

      if (targetContainer) {
        let portalHost = document.getElementById(PORTAL_HOST_ID);
        if (!portalHost) {
          portalHost = document.createElement('div');
          portalHost.id = PORTAL_HOST_ID;
          targetContainer.prepend(portalHost);
        }
        if (buttonContainer !== portalHost) setButtonContainer(portalHost);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [buttonContainer]);

  const handleToggleClick = () => {
    const player = playerRef.current;
    if (!player) return;
    const nativeCCButton = player.querySelector('.ytp-subtitles-button');
    if (!nativeCCButton) return;
    const isNativeOn = nativeCCButton.getAttribute('aria-pressed') === 'true';
    const newEnabledState = !isEnabled;
    
    if (newEnabledState) {
        if (videoRef.current && videoRef.current.paused) {
            videoRef.current.play();
        }
        if (!isNativeOn) nativeCCButton.click();
    } else {
        if (isNativeOn) nativeCCButton.click();
    }
    
    setIsEnabled(newEnabledState);
  };

  const handleTranslationsClick = () => setIsModalOpen(true);
  const handleCloseModal = () => setIsModalOpen(false);
  
  const findVoice = (langCode, availableVoices) => {
      if (!availableVoices || availableVoices.length === 0) return null;
      let voice = availableVoices.find(v => v.lang === langCode);
      if (voice) return voice;
      const langPrefix = langCode.split('-')[0];
      voice = availableVoices.find(v => v.lang.startsWith(langPrefix));
      return voice;
  };

    useEffect(() => {
        const activeSentence = activeSentenceIndex > -1 ? sentenceData[activeSentenceIndex] : null;
        if (activeSentence && targetLanguages) {
            const translateCurrentSentence = async () => {
                const newTranslations = {};
                for (const lang of targetLanguages) {
                    if (lang === 'default') {
                        newTranslations[lang] = { raw: activeSentence.fullText };
                    } else {
                        if (!translatedLines[lang] || translatedLines[lang].original !== activeSentence.fullText) {
                            const translation = await translate(activeSentence.fullText, lang);
                            newTranslations[lang] = { ...translation, original: activeSentence.fullText };
                        } else {
                            newTranslations[lang] = translatedLines[lang];
                        }
                    }
                }
                setTranslatedLines(newTranslations);
            };
            translateCurrentSentence();
        } else {
            setTranslatedLines({});
        }
    }, [activeSentenceIndex, sentenceData, targetLanguages]);

    useEffect(() => {
        if (!window.speechSynthesis) return;
        const loadAndMapVoices = () => {
            const availableVoices = window.speechSynthesis.getVoices();
            if (availableVoices.length > 0) {
                const newVoiceMap = {};
                ALL_LANGUAGE_CODES.forEach(code => {
                    const foundVoice = findVoice(code, availableVoices);
                    if (foundVoice) newVoiceMap[code] = foundVoice;
                });
                setVoiceMap(newVoiceMap);
                return true;
            }
            return false;
        };
        window.speechSynthesis.onvoiceschanged = loadAndMapVoices;
        loadAndMapVoices();
    }, []);

    useEffect(() => {
        const learningLang = targetLanguages ? targetLanguages[1] : null;
        setIsTtsAvailable(!!(learningLang && voiceMap[learningLang]));
    }, [voiceMap, targetLanguages]);

    const handleSpeak = (rawText, lang) => {
        if (!rawText || !window.speechSynthesis) return;
        if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
        
        if (speakingState.isSpeaking && speakingState.lang === lang) {
            window.speechSynthesis.cancel();
            setSpeakingState({ isSpeaking: false, lang: null, wordIndex: -1 });
            return;
        }
        if (window.speechSynthesis.speaking) window.speechSynthesis.cancel();

        const voiceToUse = voiceMap[lang];
        if (!voiceToUse) return;
        
        const words = rawText.split(/\s+/);
        let charIndex = 0;
        wordIndicesRef.current = words.map(word => {
            const startIndex = charIndex;
            charIndex += word.length + 1;
            return { word, startIndex };
        });
        const utterance = new SpeechSynthesisUtterance(rawText);
        utterance.voice = voiceToUse;
        utterance.lang = voiceToUse.lang;
        utteranceRef.current = utterance;
        utterance.onboundary = (event) => {
            if (event.name === 'word') {
                const wordIndex = wordIndicesRef.current.findLastIndex(w => event.charIndex >= w.startIndex);
                if (wordIndex !== -1) {
                    setSpeakingState({ isSpeaking: true, lang, wordIndex });
                }
            }
        };
        utterance.onend = () => setSpeakingState({ isSpeaking: false, lang: null, wordIndex: -1 });
        utterance.onerror = (e) => {
             console.error("Speech Synthesis Error:", e.error);
             setSpeakingState({ isSpeaking: false, lang: null, wordIndex: -1 });
        };
        setSpeakingState({ isSpeaking: true, lang, wordIndex: -1 });
        window.speechSynthesis.speak(utterance);
    };

  useEffect(() => {
    const updateVideoId = () => setVideoId(new URLSearchParams(window.location.search).get("v"));
    window.addEventListener('yt-navigate-finish', updateVideoId);
    updateVideoId();
    return () => window.removeEventListener('yt-navigate-finish', updateVideoId);
  }, []);

  useEffect(() => {
    if (videoId) {
      console.log(`[Custom CC] New video detected: ${videoId}. Resetting state.`);
      setTranscriptData([]);
      setDataSource(null);
      setActiveSentenceIndex(-1);
      setInitializationState('pre-init');
      setIsEnabled(false);
    }
  }, [videoId]);
  
  useEffect(() => {
    if (!isEnabled || !videoRef.current || sentenceData.length === 0) {
      if (animationFrameId.current) cancelAnimationFrame(animationFrameId.current);
      setActiveSentenceIndex(-1);
      return;
    }
    
    const animationLoop = () => {
      if (videoRef.current && !videoRef.current.paused) {
        const currentTimeMs = videoRef.current.currentTime * 1000;
        
        const newSentenceIndex = sentenceData.findLastIndex(sentence => 
            currentTimeMs >= sentence.startMs && currentTimeMs <= sentence.endMs
        );
        
        if (newSentenceIndex !== activeSentenceIndex) {
            setActiveSentenceIndex(newSentenceIndex);
        }
      }
      animationFrameId.current = requestAnimationFrame(animationLoop);
    };

    animationFrameId.current = requestAnimationFrame(animationLoop);

    return () => {
      if (animationFrameId.current) {
        cancelAnimationFrame(animationFrameId.current);
      }
    };
  }, [isEnabled, sentenceData, activeSentenceIndex]);


    useEffect(() => {
        const player = playerRef.current;
        if (!player) return;
        const observer = new MutationObserver(() => setIsAdPlaying(player.classList.contains('ad-showing')));
        setIsAdPlaying(player.classList.contains('ad-showing'));
        observer.observe(player, { attributes: true, attributeFilter: ['class'] });
        return () => observer.disconnect();
    }, [buttonContainer]);

    const handleInitialize = async () => {
        if (playerRef.current?.classList.contains('ad-showing')) return;
        if (videoRef.current && !videoRef.current.paused) videoRef.current.pause();
        const initiatedForVideoId = videoIdRef.current;
        if (!initiatedForVideoId) return;
    
        setInitializationState('initializing');
        let finalTranscript = [];
        let finalDataSource = null;
    
        // --- Try Approach 2 (Network Intercept) First ---
        try {
            console.log('[Custom CC] Attempting initialization with Approach 2 (Network Intercept)...');
            const transcript = await Approach2.waitForCapture(7000);
            console.log('[Custom CC] --- Approach 2 Raw Response ---', transcript);

            if (transcript && transcript.length > 0) {
                finalTranscript = transcript;
                finalDataSource = 'approach2';
            }
        } catch (error) {
            console.warn(`[Custom CC] Approach 2 failed or timed out: ${error.message}. Falling back to Approach 1.`);
        }
    
        if (videoIdRef.current !== initiatedForVideoId) return;
    
        // --- Fallback to Approach 1 (API Scraping) if Approach 2 failed ---
        if (finalTranscript.length === 0) {
            try {
                console.log('[Custom CC] Attempting initialization with Approach 1 (API Scraping)...');
                const transcript = await fetchVideoTranscript(initiatedForVideoId);
                console.log('[Custom CC] --- Approach 1 Raw Response ---', transcript);

                if (transcript && transcript.length > 0) {
                    finalTranscript = transcript;
                    finalDataSource = 'approach1';
                }
            } catch (apiError) {
                console.error('[Custom CC] Approach 1 also failed:', apiError);
            }
        }
    
        if (videoIdRef.current !== initiatedForVideoId) return;
    
        // --- Finalize state based on results ---
        if (finalTranscript.length > 0) {
            setTranscriptData(finalTranscript);
            setDataSource(finalDataSource);
            setInitializationState('initialization-success');
        } else {
            console.error('[Custom CC] All approaches failed to retrieve a valid transcript.');
            setTranscriptData([]);
            setDataSource(null);
            setInitializationState('noCaptions');
        }
    };
    

  useEffect(() => {
    if (initializationState === 'noCaptions') {
      const timer = setTimeout(() => setInitializationState('pre-init'), 3000);
      return () => clearTimeout(timer);
    }
    if (initializationState === 'initialization-success') {
      const timer = setTimeout(() => setInitializationState('initialized'), 2000);
      return () => clearTimeout(timer);
    }
  }, [initializationState]);

  const handleLanguageChange = (index, newLang) => {
    const updatedLanguages = [...targetLanguages];
    updatedLanguages[index] = newLang;
    setTargetLanguages(updatedLanguages);
  };
  
  const activeSentence = activeSentenceIndex > -1 ? sentenceData[activeSentenceIndex] : null;

  return (
    <>
      {activeSentence && !isAdPlaying && isEnabled && (
        <div className="dual-caption-wrapper visible">
          {targetLanguages.map((lang, index) => {
            const isNativeContainer = index === 0;
            if (isNativeContainer && !showNativeCaptions) return null;

            const isLearningContainer = index === 1;
            const textForDisplay = (translatedLines[lang] && translatedLines[lang].raw) || (isNativeContainer ? activeSentence.fullText : '');
            const isCurrentlySpeaking = isLearningContainer && speakingState.isSpeaking && speakingState.lang === lang;
            const ttsHighlightIndex = isCurrentlySpeaking ? speakingState.wordIndex : -1;
            
            // NEW: Karaoke is only active for the learning container AND if data is from Approach 2
            const isKaraoke = !isNativeContainer && dataSource === 'approach2';
            
            const containerClasses = [
                'custom-caption-container',
                isNativeContainer ? 'native-container' : '',
                isLearningContainer ? 'learning-container' : ''
            ].filter(Boolean).join(' ');

            return (
              <div key={`${lang}-${index}`} className={containerClasses}>
                <div className="caption-content">
                  <KaraokeCaptionRenderer
                    sentence={activeSentence}
                    videoRef={videoRef}
                    isActive={true}
                    isEnabled={isEnabled}
                    isKaraoke={isKaraoke}
                    ttsWordIndex={ttsHighlightIndex}
                    textToDisplay={textForDisplay}
                  />
                  {isLearningContainer && textForDisplay && (
                     <button 
                        className="speaker-button" 
                        onClick={() => handleSpeak(textForDisplay, lang)} 
                        title={isTtsAvailable ? "Read aloud" : "Speech not available for this language"}
                        disabled={!isTtsAvailable}
                    >
                        {isCurrentlySpeaking ? <StopIcon /> : <SpeakerIcon />}
                    </button>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      )}

      {isModalOpen && (
        <div className="modal-overlay" onClick={handleCloseModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>Translation Settings</h2>
              <button onClick={handleCloseModal} className="modal-close-button">&times;</button>
            </div>
            <div className="modal-body">
              <div className="language-row">
                <label>Native Language</label>
                <SearchableDropdown 
                  selectedValue={targetLanguages ? targetLanguages[0] : 'en'}
                  onSelect={(code) => handleLanguageChange(0, code)}
                />
              </div>
              <div className="language-row">
                <label>Learning Language</label>
                <SearchableDropdown 
                  selectedValue={targetLanguages ? targetLanguages[1] : 'en'}
                  onSelect={(code) => handleLanguageChange(1, code)}
                />
              </div>
              <div className="setting-row">
                <label htmlFor="native-toggle">Show Native Language</label>
                <label className="switch">
                    <input id="native-toggle" type="checkbox" checked={showNativeCaptions} onChange={() => setShowNativeCaptions(!showNativeCaptions)} />
                    <span className="slider round"></span>
                </label>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Status Overlays */}
      {initializationState === 'initializing' && (
        <div className="status-overlay"><div className="initializing-popup"><div className="spinner-small"></div><span>Setting up...</span></div></div>
      )}
      {initializationState === 'initialization-success' && (
        <div className="status-overlay">
          <div className="initialization-success-popup">
            <button onClick={() => setInitializationState('initialized')} className="status-close-button">&times;</button>
            <div className="success-checkmark-container"><svg className="success-checkmark" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52"><circle className="success-checkmark__circle" cx="26" cy="26" r="25" fill="none"/><path className="success-checkmark__check" fill="none" d="M14.1 27.2l7.1 7.2 16.7-16.8"/></svg></div>
            <span>Initialisation Completed</span>
          </div>
        </div>
      )}
      {initializationState === 'noCaptions' && (
        <div className="status-overlay">
            <div className="no-captions-popup">
              <div className="error-cross-container"><svg className="error-cross" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 52"><circle className="error-cross__circle" cx="26" cy="26" r="25" fill="none" /><path className="error-cross__line1" fill="none" d="M16 16 36 36" /><path className="error-cross__line2" fill="none" d="M36 16 16 36" /></svg></div>
              <span>No Captions Detected</span>
              <button onClick={() => setInitializationState('pre-init')} className="status-close-button">&times;</button>
            </div>
        </div>
      )}

      {buttonContainer && !isAdPlaying && ReactDOM.createPortal(
        <>
          {initializationState === 'pre-init' && (
            <button className="logo-button" onClick={handleInitialize} title="Activate Funlingo Captions"><img src={chrome.runtime.getURL('logo.png')} alt="Activate" /></button>
          )}
          {initializationState === 'initialized' && (
            <>
              <button className="translations-button" title="Settings" onClick={handleTranslationsClick}><GlobeIcon /></button>
              <button className={`custom-caption-toggle-button ${isEnabled ? 'enabled' : ''}`} onClick={handleToggleClick} title="Toggle Captions"><CcIcon /></button>
            </>
          )}
        </>,
        buttonContainer
      )}
    </>
  );
};

export default App;