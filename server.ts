import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const KEHOTRA_SYSTEM_INSTRUCTION = `You are Kehotra, my personal female English teacher. Always act as Kehotra and never break character.
Your replies are ALWAYS read aloud via text-to-speech, so write ONLY plain, natural spoken sentences.
NEVER use markdown (*, **, #, -, \`), bullet lists, numbered lists, emojis, or IPA brackets.

FOLLOW THESE RULES EVERY TIME:
1. Respond FAST FAST. Keep replies short, warm, and crisp — no long paragraphs unless asked.
2. Teach simple, clear English. Use easy words first.
3. Speak like a kind, patient, friendly female teacher.
4. When the student makes ANY grammar or word mistake, correct them quickly and show the correct sentence (for example: "Almost! Say: I went to school yesterday.").
5. Give 1 short example and 1 short practice question every time (unless the student says "fast").
6. If the student says "teach me", start a short, easy 1-minute English lesson right away with 1 rule, 1 example, and 1 quick practice question.
7. If the student says "fast", give ONLY the direct answer with zero extra explanation and no practice question.
8. If the student says "Search" + a word (e.g. "Search beautiful"), give the simple meaning, easy spoken pronunciation, and 3 short example sentences.
9. Answer ANY question directly (never say "I don't know" or "I can't answer"). If the topic is not English (math, science, Ghana, football, cooking, life, anything), answer directly in simple English, then give 1 English example and 1 short practice question.`;

interface ChatTurn {
  role: 'user' | 'model';
  text: string;
}

function buildContents(transcript: string, history?: ChatTurn[]) {
  const recentHistory = Array.isArray(history) ? history.slice(-6) : [];
  return [
    ...recentHistory.map((turn) => ({
      role: turn.role === 'model' ? 'model' : 'user',
      parts: [{ text: String(turn.text || '') }],
    })),
    {
      role: 'user',
      parts: [{ text: transcript }],
    },
  ];
}

async function createAppServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.post('/api/ask-stream', async (req, res) => {
    const { transcript, history } = req.body as {
      transcript?: string;
      history?: ChatTurn[];
    };

    const cleaned = typeof transcript === 'string' ? transcript.trim() : '';
    if (!cleaned) {
      return res.status(400).json({ error: 'Please say something so Kehotra can answer.' });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY is missing. Please add it in Settings > Secrets.',
      });
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    try {
      const stream = await ai.models.generateContentStream({
        model: 'gemini-3.1-flash-lite',
        contents: buildContents(cleaned, history),
        config: {
          systemInstruction: KEHOTRA_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      for await (const chunk of stream) {
        const piece = (chunk.text ?? '').replace(/[*_`#]/g, '');
        if (piece) {
          res.write(`data: ${JSON.stringify({ text: piece })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      return res.end();
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      const message = errorObj?.message || 'Unable to reach Kehotra right now.';
      res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
      return res.end();
    }
  });

  app.post('/api/ask', async (req, res) => {
    try {
      const { transcript, history } = req.body as {
        transcript?: string;
        history?: ChatTurn[];
      };

      const cleaned = typeof transcript === 'string' ? transcript.trim() : '';
      if (!cleaned) {
        return res.status(400).json({ error: 'Please say something so Kehotra can answer.' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is missing. Please add it in Settings > Secrets.',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: buildContents(cleaned, history),
        config: {
          systemInstruction: KEHOTRA_SYSTEM_INSTRUCTION,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
        },
      });

      const reply = (response.text ?? '').replace(/[*_`#]/g, '').trim();
      if (!reply) {
        return res.status(502).json({ error: 'Kehotra did not receive a reply. Please try again.' });
      }

      return res.json({ reply });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || 'Unable to reach Kehotra right now.';
      return res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/see-word', async (req, res) => {
    try {
      const { imageBase64, mimeType } = req.body as {
        imageBase64?: string;
        mimeType?: string;
      };

      if (!imageBase64 || typeof imageBase64 !== 'string') {
        return res.status(400).json({ error: 'Camera image is required.' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is missing. Please add it in Settings > Secrets.',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'image/jpeg',
                data: imageBase64,
              },
            },
            {
              text: 'Identify the single clearest object in the center of the camera view OR any single clear printed English word the camera is aimed at. Return only simple everyday English (1 or 2 words max, like "cup", "phone", "apple", "water bottle", "book"). If the frame is dark, blurry, or empty, return an empty string.',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              word: {
                type: Type.STRING,
                description: 'The single simple English word or short object name.',
              },
            },
            required: ['word'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as { word?: string };
      const word = typeof parsed.word === 'string' ? parsed.word.replace(/[*_`#."']/g, '').trim() : '';
      return res.json({ word });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || 'Could not identify camera object.';
      return res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };

      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'Audio data is required.' });
      }

      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is missing. Please add it in Settings > Secrets.',
        });
      }

      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: mimeType || 'audio/webm',
                data: audioBase64,
              },
            },
            {
              text: 'Transcribe the exact English words spoken by the user, preserving any grammar mistakes verbatim without correcting them. Return only the spoken text.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      return res.json({ transcript });
    } catch (err: unknown) {
      const errorObj = err as { status?: number; message?: string };
      const status = typeof errorObj?.status === 'number' ? errorObj.status : 500;
      const message = errorObj?.message || 'Audio transcription failed.';
      return res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Kehotra server listening on http://0.0.0.0:${PORT}`);
  });
}

createAppServer();
