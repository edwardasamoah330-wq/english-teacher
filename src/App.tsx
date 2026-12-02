import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Download, Settings, X } from 'lucide-react';
import { RobotFace } from './components/RobotFace';
import { usePWAInstall } from './hooks/usePWAInstall';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike extends Event {
  error: string;
}

interface SpeechRecognitionLike extends EventTarget {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;
type SpeechSpeed = 'normal' | 'slow';

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

const GREETING_TEXT = "Hello, I'm Kehotra, your English teacher. What do you want to learn today?";
const SPEED_STORAGE_KEY = 'kehotra_speech_speed';

function pickFemaleEnglishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const pool = englishVoices.length > 0 ? englishVoices : voices;

  const preferredNames = [
    'google uk english female',
    'google us english',
    'samantha',
    'victoria',
    'karen',
    'moira',
    'tessa',
    'aria',
    'jenny',
    'sonia',
    'libby',
    'zira',
    'susan',
    'female',
    'woman',
  ];

  for (const name of preferredNames) {
    const found = pool.find((v) => v.name.toLowerCase().includes(name));
    if (found) return found;
  }

  return pool[0] ?? null;
}

export function App() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const [speechSpeed, setSpeechSpeed] = useState<SpeechSpeed>(() => {
    try {
      return localStorage.getItem(SPEED_STORAGE_KEY) === 'slow' ? 'slow' : 'normal';
    } catch {
      return 'normal';
    }
  });

  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);
  const [mouthStep, setMouthStep] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Camera word pronunciation state
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraWord, setCameraWord] = useState<string>('');
  const [isScanningCamera, setIsScanningCamera] = useState(false);

  const hasGreetedRef = useRef(false);
  const historyRef = useRef<ChatTurn[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const mouthIntervalRef = useRef<number | null>(null);
  const speechQueueRef = useRef<Array<{ text: string; rateOverride?: number }>>([]);
  const isQueueActiveRef = useRef(false);
  const streamFinishedRef = useRef(false);
  const onQueueDoneRef = useRef<(() => void) | null>(null);
  const speechSpeedRef = useRef<SpeechSpeed>(speechSpeed);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastSpokenCameraWordRef = useRef<string>('');
  const isSpeakingRef = useRef(false);
  const isScanningRef = useRef(false);

  useEffect(() => {
    speechSpeedRef.current = speechSpeed;
    try {
      localStorage.setItem(SPEED_STORAGE_KEY, speechSpeed);
    } catch {
      // ignore storage errors
    }
  }, [speechSpeed]);

  useEffect(() => {
    isSpeakingRef.current = isSpeaking;
  }, [isSpeaking]);

  useEffect(() => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const loadVoices = () => {
      voicesRef.current = window.speechSynthesis.getVoices();
    };
    loadVoices();
    window.speechSynthesis.addEventListener('voiceschanged', loadVoices);
    return () => {
      window.speechSynthesis.removeEventListener('voiceschanged', loadVoices);
    };
  }, []);

  useEffect(() => {
    if (isSpeaking) {
      mouthIntervalRef.current = window.setInterval(() => {
        setMouthStep((prev) => (prev + 1) % 4);
      }, 105);
    } else {
      if (mouthIntervalRef.current) {
        window.clearInterval(mouthIntervalRef.current);
        mouthIntervalRef.current = null;
      }
      setMouthStep(0);
    }
    return () => {
      if (mouthIntervalRef.current) {
        window.clearInterval(mouthIntervalRef.current);
        mouthIntervalRef.current = null;
      }
    };
  }, [isSpeaking]);

  useEffect(() => {
    return () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      recognitionRef.current?.abort();
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const stopSpeaking = useCallback(() => {
    speechQueueRef.current = [];
    isQueueActiveRef.current = false;
    streamFinishedRef.current = true;
    onQueueDoneRef.current = null;
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const getBaseRate = () => (speechSpeedRef.current === 'slow' ? 0.72 : 1.0);

  const pumpSpeechQueue = useCallback(() => {
    if (isQueueActiveRef.current) return;
    const next = speechQueueRef.current.shift();
    if (!next) {
      if (streamFinishedRef.current) {
        setIsSpeaking(false);
        const doneCb = onQueueDoneRef.current;
        onQueueDoneRef.current = null;
        doneCb?.();
      }
      return;
    }

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      speechQueueRef.current = [];
      setIsSpeaking(false);
      return;
    }

    isQueueActiveRef.current = true;
    setIsSpeaking(true);

    const utterance = new SpeechSynthesisUtterance(next.text);
    const voice = pickFemaleEnglishVoice(
      voicesRef.current.length ? voicesRef.current : window.speechSynthesis.getVoices()
    );
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'en-US';
    }
    utterance.pitch = 1.08;
    utterance.rate = next.rateOverride ?? getBaseRate();

    utterance.onboundary = () => {
      setMouthStep((prev) => (prev + 1) % 4);
    };

    const finishSegment = () => {
      isQueueActiveRef.current = false;
      pumpSpeechQueue();
    };

    utterance.onend = finishSegment;
    utterance.onerror = finishSegment;

    window.speechSynthesis.speak(utterance);
  }, []);

  const enqueueSpeech = useCallback(
    (text: string, rateOverride?: number) => {
      const cleaned = text.trim();
      if (!cleaned) return;
      speechQueueRef.current.push({ text: cleaned, rateOverride });
      pumpSpeechQueue();
    },
    [pumpSpeechQueue]
  );

  const speakText = useCallback(
    (text: string, onDone?: () => void, rateOverride?: number) => {
      stopSpeaking();
      streamFinishedRef.current = true;
      onQueueDoneRef.current = onDone ?? null;
      enqueueSpeech(text, rateOverride);
    },
    [enqueueSpeech, stopSpeaking]
  );

  const askKehotraFast = useCallback(
    async (transcript: string, startListeningFn: () => void) => {
      setErrorMessage(null);
      setIsThinking(true);
      stopSpeaking();
      streamFinishedRef.current = false;

      let fullReply = '';
      let buffer = '';

      onQueueDoneRef.current = () => {
        const lower = fullReply.toLowerCase();
        if (lower.includes('repeat') || lower.includes('say it with me')) {
          startListeningFn();
        }
      };

      try {
        const res = await fetch('/api/ask-stream', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            transcript,
            history: historyRef.current.slice(-6),
          }),
        });

        if (!res.ok || !res.body) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'Could not reach Kehotra.');
        }

        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let sseRemainder = '';

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          sseRemainder += decoder.decode(value, { stream: true });
          const events = sseRemainder.split('\n\n');
          sseRemainder = events.pop() ?? '';

          for (const rawEvent of events) {
            const line = rawEvent.trim();
            if (!line.startsWith('data:')) continue;
            const jsonStr = line.slice(5).trim();
            if (!jsonStr) continue;

            const payload = JSON.parse(jsonStr) as {
              text?: string;
              done?: boolean;
              error?: string;
            };

            if (payload.error) {
              throw new Error(payload.error);
            }

            if (payload.text) {
              setIsThinking(false);
              fullReply += payload.text;
              buffer += payload.text;

              let match = buffer.match(/^([\s\S]*?[.!?])(\s+|$)/);
              while (match && match[1].trim().length > 0) {
                const sentence = match[1].trim();
                buffer = buffer.slice(match[0].length);
                enqueueSpeech(sentence);
                match = buffer.match(/^([\s\S]*?[.!?])(\s+|$)/);
              }
            }
          }
        }

        if (buffer.trim()) {
          enqueueSpeech(buffer.trim());
        }

        streamFinishedRef.current = true;
        pumpSpeechQueue();

        if (fullReply.trim()) {
          historyRef.current = [
            ...historyRef.current.slice(-6),
            { role: 'user', text: transcript },
            { role: 'model', text: fullReply.trim() },
          ];
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Something went wrong.';
        setIsThinking(false);
        streamFinishedRef.current = true;
        setErrorMessage(message);
        speakText(message);
      } finally {
        setIsThinking(false);
      }
    },
    [enqueueSpeech, pumpSpeechQueue, speakText, stopSpeaking]
  );

  const startFallbackRecording = useCallback(
    async (startListeningFn: () => void) => {
      try {
        setErrorMessage(null);
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : 'audio/mp4';
        const recorder = new MediaRecorder(stream, { mimeType });
        const chunks: BlobPart[] = [];
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = async () => {
          setIsListening(false);
          stream.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;

          const blob = new Blob(chunks, { type: mimeType });
          if (blob.size < 400) return;

          setIsThinking(true);
          try {
            const base64 = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => {
                const result = String(reader.result || '');
                resolve(result.split(',')[1] || '');
              };
              reader.onerror = reject;
              reader.readAsDataURL(blob);
            });

            const trRes = await fetch('/api/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ audioBase64: base64, mimeType }),
            });
            const trData = await trRes.json();
            if (!trRes.ok) throw new Error(trData.error || 'Could not hear you clearly.');

            const spoken = String(trData.transcript || '').trim();
            if (spoken) {
              await askKehotraFast(spoken, startListeningFn);
            } else {
              setIsThinking(false);
            }
          } catch (err: unknown) {
            setIsThinking(false);
            const message = err instanceof Error ? err.message : 'Please try speaking again.';
            setErrorMessage(message);
            speakText(message);
          }
        };

        setIsListening(true);
        recorder.start();
        window.setTimeout(() => {
          if (recorder.state === 'recording') recorder.stop();
        }, 5000);
      } catch {
        setIsListening(false);
        const msg = 'Please allow microphone access so I can hear you.';
        setErrorMessage(msg);
        speakText(msg);
      }
    },
    [askKehotraFast, speakText]
  );

  const startListening = useCallback(() => {
    setErrorMessage(null);
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!Recognition) {
      void startFallbackRecording(startListening);
      return;
    }

    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }

    const recognition = new Recognition();
    recognition.lang = 'en-US';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;
    recognitionRef.current = recognition;

    let finalTranscript = '';

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const chunk = event.results[i][0]?.transcript || '';
        if (event.results[i].isFinal) {
          finalTranscript += `${chunk} `;
        }
      }

      if (finalTranscript.trim()) {
        const text = finalTranscript.trim();
        finalTranscript = '';
        recognition.stop();
        setIsListening(false);
        void askKehotraFast(text, startListening);
      }
    };

    recognition.onerror = (event) => {
      setIsListening(false);
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        const msg = 'Please allow microphone access so I can hear your voice.';
        setErrorMessage(msg);
        speakText(msg);
      } else if (event.error !== 'aborted' && event.error !== 'no-speech') {
        void startFallbackRecording(startListening);
      }
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    try {
      recognition.start();
    } catch {
      void startFallbackRecording(startListening);
    }
  }, [askKehotraFast, speakText, startFallbackRecording]);

  const handleTalkPress = () => {
    setErrorMessage(null);

    if (!hasGreetedRef.current) {
      hasGreetedRef.current = true;
      speakText(GREETING_TEXT, () => {
        startListening();
      });
      return;
    }

    if (isSpeaking) {
      stopSpeaking();
      startListening();
      return;
    }

    if (isListening) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current?.state === 'recording') {
        mediaRecorderRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    startListening();
  };

  // Camera Word Pronunciation Logic
  const scanCameraFrame = useCallback(
    async (forceSpeak = false) => {
      if (!videoRef.current || !isCameraOn || isScanningRef.current) return;
      if (!forceSpeak && isSpeakingRef.current) return;

      const video = videoRef.current;
      if (video.readyState < 2 || video.videoWidth === 0) return;

      isScanningRef.current = true;
      setIsScanningCamera(true);

      try {
        const canvas = canvasRef.current || document.createElement('canvas');
        canvasRef.current = canvas;
        const targetWidth = 480;
        const scale = targetWidth / video.videoWidth;
        canvas.width = targetWidth;
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.7);
        const imageBase64 = dataUrl.split(',')[1] || '';
        if (!imageBase64) return;

        const res = await fetch('/api/see-word', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ imageBase64, mimeType: 'image/jpeg' }),
        });

        if (!res.ok) return;
        const data = (await res.json()) as { word?: string };
        const detected = (data.word || '').trim();
        if (!detected) return;

        setCameraWord(detected);
        const normalized = detected.toLowerCase();
        if (forceSpeak || normalized !== lastSpokenCameraWordRef.current) {
          lastSpokenCameraWordRef.current = normalized;
          speakText(detected);
        }
      } catch {
        // fail silently on background camera frames
      } finally {
        isScanningRef.current = false;
        setIsScanningCamera(false);
      }
    },
    [isCameraOn, speakText]
  );

  const stopCamera = useCallback(() => {
    cameraStreamRef.current?.getTracks().forEach((t) => t.stop());
    cameraStreamRef.current = null;
    setIsCameraOn(false);
    setCameraWord('');
    lastSpokenCameraWordRef.current = '';
  }, []);

  const toggleCamera = async () => {
    if (isCameraOn) {
      stopCamera();
      return;
    }

    setErrorMessage(null);
    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      cameraStreamRef.current = stream;
      setIsCameraOn(true);
    } catch {
      const msg = 'Please allow camera access so I can read and pronounce objects for you.';
      setErrorMessage(msg);
      speakText(msg);
    }
  };

  useEffect(() => {
    if (isCameraOn && videoRef.current && cameraStreamRef.current) {
      videoRef.current.srcObject = cameraStreamRef.current;
      void videoRef.current.play().catch(() => {});
    }
  }, [isCameraOn]);

  useEffect(() => {
    if (!isCameraOn) return;
    const firstTimer = window.setTimeout(() => {
      void scanCameraFrame(true);
    }, 600);
    const interval = window.setInterval(() => {
      void scanCameraFrame(false);
    }, 1800);
    return () => {
      window.clearTimeout(firstTimer);
      window.clearInterval(interval);
    };
  }, [isCameraOn, scanCameraFrame]);

  const handleInstallPress = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowInstallGuide(true);
  };

  return (
    <main className="relative h-[100dvh] w-full bg-[#0a1a3a] text-white overflow-hidden select-none">
      {/* Full-Screen Lifelike Kehotra Face */}
      <div className="absolute inset-0 flex items-center justify-center">
        <RobotFace
          isListening={isListening}
          isSpeaking={isSpeaking}
          isThinking={isThinking}
          mouthStep={mouthStep}
        />
      </div>

      {/* Subtle Bottom Gradient Scrim for clean contrast over full-screen portrait */}
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#0a1a3a]/90 via-[#0a1a3a]/45 to-transparent"
        aria-hidden="true"
      />

      {/* Top Controls: Camera Word Pronouncer + Settings + Install */}
      <div className="fixed top-[max(0.9rem,env(safe-area-inset-top))] right-4 z-40 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleCamera}
          className={`flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-full border backdrop-blur-md transition active:scale-[0.96] ${
            isCameraOn
              ? 'bg-sky-400 text-[#0a1a3a] border-sky-200'
              : 'bg-[#0a1a3a]/65 hover:bg-[#0a1a3a]/85 text-white border-white/25'
          }`}
          aria-label={isCameraOn ? 'Turn off camera word pronouncer' : 'Turn on camera word pronouncer'}
          title={isCameraOn ? 'Camera On' : 'Camera Word Pronouncer'}
        >
          {isCameraOn ? (
            <CameraOff className="w-4 h-4 shrink-0" aria-hidden="true" />
          ) : (
            <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          onClick={() => setShowSettings(true)}
          className="flex items-center justify-center min-h-[44px] min-w-[44px] px-3 rounded-full bg-[#0a1a3a]/65 hover:bg-[#0a1a3a]/85 active:scale-[0.96] border border-white/25 text-white backdrop-blur-md transition"
          aria-label="Open speech speed settings"
          title="Settings"
        >
          <Settings className="w-4 h-4 shrink-0" aria-hidden="true" />
        </button>

        {!isInstalled && (
          <button
            type="button"
            onClick={handleInstallPress}
            className="flex items-center gap-2 min-h-[44px] px-4 py-2 rounded-full bg-[#0a1a3a]/65 hover:bg-[#0a1a3a]/85 active:scale-[0.96] border border-white/25 text-sm font-medium text-white backdrop-blur-md transition"
            aria-label="Install Kehotra app"
          >
            <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="whitespace-nowrap">Install</span>
          </button>
        )}
      </div>

      {/* Live Camera Preview & Detected Word (bottom-left PiP when Camera is ON) */}
      {isCameraOn && (
        <div className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-4 z-30 flex flex-col items-start gap-1.5">
          <button
            type="button"
            onClick={() => void scanCameraFrame(true)}
            className="relative w-28 h-36 sm:w-36 sm:h-44 rounded-2xl overflow-hidden border-2 border-sky-300/70 shadow-2xl bg-black/70 text-left focus-visible:outline-2 focus-visible:outline-sky-300"
            aria-label="Tap to pronounce what the camera sees"
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 px-2 py-1.5 bg-gradient-to-t from-black/85 via-black/55 to-transparent">
              <p className="text-xs font-semibold text-white truncate">
                {cameraWord ? cameraWord : isScanningCamera ? 'Looking...' : 'Point camera'}
              </p>
            </div>
          </button>
        </div>
      )}

      {/* Bottom Stage: Listening indicator + Single TALK Button */}
      <div className="fixed inset-x-0 bottom-0 z-30 flex flex-col items-center justify-end pb-[max(1.5rem,env(safe-area-inset-bottom))] px-4 pointer-events-none">
        <div className="h-8 mb-2 flex items-center justify-center">
          {isListening && (
            <p
              className="text-lg sm:text-xl font-semibold tracking-wide text-sky-300 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]"
              role="status"
              aria-live="polite"
            >
              Listening...
            </p>
          )}
          {!isListening && errorMessage && (
            <p
              className="text-sm text-rose-200 bg-[#0a1a3a]/85 px-3 py-1 rounded-full text-center max-w-xs"
              role="alert"
            >
              {errorMessage}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={handleTalkPress}
          className={`pointer-events-auto min-h-[58px] min-w-[200px] sm:min-w-[240px] px-12 py-3.5 rounded-full text-xl font-bold tracking-wider transition-all duration-150 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-sky-300 active:scale-[0.96] shadow-[0_12px_32px_rgba(10,26,58,0.65)] ${
            isListening
              ? 'bg-sky-400 text-[#0a1a3a] ring-4 ring-sky-300/50'
              : 'bg-white text-[#0a1a3a] hover:bg-sky-100'
          }`}
          style={{ fontFamily: '"Outfit", sans-serif' }}
        >
          TALK
        </button>
      </div>

      {/* Simple Settings Modal for Speech Speed (Normal / Slow) */}
      {showSettings && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowSettings(false)}
        >
          <div
            className="w-full max-w-xs rounded-3xl bg-[#102552] border border-white/15 p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="settings-title"
          >
            <div className="flex items-center justify-between">
              <h2
                id="settings-title"
                className="text-lg font-semibold"
                style={{ fontFamily: '"Outfit", sans-serif' }}
              >
                Settings
              </h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full hover:bg-white/10 transition"
                aria-label="Close settings"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-4">
              <p className="text-sm text-sky-100 mb-2.5">Kehotra Speech Speed</p>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#0a1a3a] border border-white/10">
                <button
                  type="button"
                  onClick={() => setSpeechSpeed('normal')}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold transition ${
                    speechSpeed === 'normal'
                      ? 'bg-white text-[#0a1a3a] shadow-sm'
                      : 'text-sky-100 hover:text-white'
                  }`}
                >
                  Normal
                </button>
                <button
                  type="button"
                  onClick={() => setSpeechSpeed('slow')}
                  className={`min-h-[44px] rounded-lg text-sm font-semibold transition ${
                    speechSpeed === 'slow'
                      ? 'bg-sky-400 text-[#0a1a3a] shadow-sm'
                      : 'text-sky-100 hover:text-white'
                  }`}
                >
                  Slow
                </button>
              </div>
              <p className="mt-2.5 text-xs text-sky-200/80">
                Use Slow mode to hear every English word clearly for pronunciation practice.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Install Guide Modal */}
      {showInstallGuide && !isInstalled && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-sm p-4"
          onClick={() => setShowInstallGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-[#102552] border border-white/15 p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg font-semibold" style={{ fontFamily: '"Outfit", sans-serif' }}>
              Install Kehotra
            </h2>
            {isIOS ? (
              <p className="mt-3 text-sm text-sky-100 leading-relaxed">
                1. Tap the <strong>Share</strong> button in Safari.
                <br />
                2. Scroll down and tap <strong>Add to Home Screen</strong>.
              </p>
            ) : (
              <p className="mt-3 text-sm text-sky-100 leading-relaxed">
                1. Open your browser menu or look at the address bar.
                <br />
                2. Tap <strong>Install app</strong> or <strong>Add to Home screen</strong> to launch Kehotra full-screen.
              </p>
            )}
            <button
              type="button"
              onClick={() => setShowInstallGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-full bg-white text-[#0a1a3a] font-semibold text-sm hover:bg-sky-100 transition"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
