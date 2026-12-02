import React, { useEffect, useState } from 'react';

interface RobotFaceProps {
  isListening: boolean;
  isSpeaking: boolean;
  isThinking: boolean;
  mouthStep: number;
}

const KEHOTRA_IMAGE_SRC =
  '/assets/aistudio/Meta_AI_AQN9TuUZjv3stEXleNl52Jz5WkD23aX5G3TGDzP4yldZc0oDWqkNphvEu3NbUZXODLfRfzYRQwZO7r-VZPefnzu8_20261129_160519_0e778b42.jpg';

export const RobotFace: React.FC<RobotFaceProps> = ({
  isListening,
  isSpeaking,
  isThinking,
  mouthStep,
}) => {
  const [isBlinking, setIsBlinking] = useState(false);

  useEffect(() => {
    let blinkTimeout: number | undefined;
    let openTimeout: number | undefined;

    const scheduleBlink = () => {
      const delay = 2600 + Math.random() * 2400;
      blinkTimeout = window.setTimeout(() => {
        setIsBlinking(true);
        openTimeout = window.setTimeout(() => {
          setIsBlinking(false);
          scheduleBlink();
        }, 135);
      }, delay);
    };

    scheduleBlink();
    return () => {
      if (blinkTimeout) window.clearTimeout(blinkTimeout);
      if (openTimeout) window.clearTimeout(openTimeout);
    };
  }, []);

  // Subtle jaw displacement in pixels relative to container during speech
  const jawDropPct = !isSpeaking
    ? 0
    : mouthStep % 4 === 1
      ? 1.15
      : mouthStep % 4 === 0
        ? 0.75
        : mouthStep % 4 === 2
          ? 0.5
          : 0.12;

  const mouthOpeningScale = !isSpeaking
    ? 0
    : mouthStep % 4 === 1
      ? 1
      : mouthStep % 4 === 0
        ? 0.65
        : mouthStep % 4 === 2
          ? 0.45
          : 0.1;

  return (
    <div
      className="relative flex items-center justify-center w-full h-full overflow-hidden select-none"
      aria-label="Kehotra AI English teacher face"
    >
      {/* Large full-screen square stage so facial landmarks remain 100% aligned */}
      <div
        className="relative aspect-square w-[max(100vw,94dvh)] max-w-[1150px] shrink-0"
        style={{
          maskImage: 'radial-gradient(ellipse 68% 72% at 50% 50%, black 58%, transparent 98%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 68% 72% at 50% 50%, black 58%, transparent 98%)',
        }}
      >
        {/* Base Lifelike Humanoid Photo */}
        <img
          src={KEHOTRA_IMAGE_SRC}
          alt="Kehotra, your AI English teacher"
          draggable={false}
          className="w-full h-full object-cover pointer-events-none"
        />

        {/* Subtle luminous eye responsiveness when listening or thinking */}
        {(isListening || isThinking) && (
          <>
            <div
              className="pointer-events-none absolute rounded-full blur-md transition-opacity duration-200"
              style={{
                left: '36.8%',
                top: '46.6%',
                width: '3.6%',
                height: '3.6%',
                backgroundColor: isListening
                  ? 'rgba(56, 189, 248, 0.55)'
                  : 'rgba(167, 139, 250, 0.5)',
              }}
            />
            <div
              className="pointer-events-none absolute rounded-full blur-md transition-opacity duration-200"
              style={{
                left: '59.6%',
                top: '46.6%',
                width: '3.6%',
                height: '3.6%',
                backgroundColor: isListening
                  ? 'rgba(56, 189, 248, 0.55)'
                  : 'rgba(167, 139, 250, 0.5)',
              }}
            />
          </>
        )}

        {/* Natural Eyelid Blink Overlays aligned directly to Kehotra's eyes */}
        <div
          className="pointer-events-none absolute rounded-[50%] transition-transform duration-75 ease-in-out"
          style={{
            left: '34.5%',
            top: '45.2%',
            width: '9.2%',
            height: '4.6%',
            background: 'linear-gradient(180deg, #b88b76 0%, #c99d88 75%, #4a352c 100%)',
            transformOrigin: 'top center',
            transform: `scaleY(${isBlinking ? 1 : 0})`,
            opacity: isBlinking ? 0.96 : 0,
          }}
        />
        <div
          className="pointer-events-none absolute rounded-[50%] transition-transform duration-75 ease-in-out"
          style={{
            left: '56.3%',
            top: '45.2%',
            width: '9.2%',
            height: '4.6%',
            background: 'linear-gradient(180deg, #b88b76 0%, #c99d88 75%, #4a352c 100%)',
            transformOrigin: 'top center',
            transform: `scaleY(${isBlinking ? 1 : 0})`,
            opacity: isBlinking ? 0.96 : 0,
          }}
        />

        {/* Subtle Dark Oral Shadow behind the lip parting line when talking */}
        {isSpeaking && (
          <div
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-[50%] transition-transform duration-75"
            style={{
              top: '74.2%',
              width: '10.6%',
              height: '2.3%',
              background: 'radial-gradient(ellipse at center, #1b0b0c 45%, #3a191b 95%)',
              transform: `scaleY(${Math.max(0.15, mouthOpeningScale)})`,
              opacity: mouthOpeningScale > 0.12 ? 0.92 : 0,
            }}
          />
        )}

        {/* Articulated Photographic Lower Lip & Robotic Jaw layer that drops smoothly while speaking */}
        <img
          src={KEHOTRA_IMAGE_SRC}
          alt=""
          aria-hidden="true"
          draggable={false}
          className="absolute inset-0 w-full h-full object-cover pointer-events-none transition-transform duration-75 ease-out"
          style={{
            clipPath: 'polygon(33% 75.3%, 67% 75.3%, 64% 92%, 36% 92%)',
            WebkitClipPath: 'polygon(33% 75.3%, 67% 75.3%, 64% 92%, 36% 92%)',
            transform: `translateY(${jawDropPct}%)`,
          }}
        />
      </div>
    </div>
  );
};
