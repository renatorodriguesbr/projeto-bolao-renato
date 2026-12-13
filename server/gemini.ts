import { GoogleGenAI, Type } from '@google/genai';

export interface RecognizedTicketResult {
  ticketCode: string | null;
  games: number[][];
}

function parseValidatedDataUrl(dataUrl: string): { mimeType: string; base64Data: string } {
  const match = /^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl.trim());
  if (!match) {
    throw new Error('Formato de imagem inválido para leitura. Envie JPG, PNG ou WebP.');
  }
  const mimeType = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  return { mimeType, base64Data: match[2] };
}

export async function extractLotteryGamesFromImage(dataUrl: string): Promise<RecognizedTicketResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY não configurada no servidor. Configure a chave em Settings → Secrets para reconhecer fotos de bilhetes.'
    );
  }

  const { mimeType, base64Data } = parseValidatedDataUrl(dataUrl);

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'projeto-bolao-renato',
      },
    },
  });

  const prompt = [
    'Você é um especialista em leitura de bilhetes e volantes da Mega-Sena / Mega da Virada (Loterias Caixa, Brasil).',
    'Analise a imagem enviada e extraia TODOS os jogos (apostas) presentes no comprovante ou volante fotografado.',
    'Regras estritas:',
    '1. Cada jogo possui entre 6 e 15 dezenas distintas, números inteiros de 1 a 60.',
    '2. Se o bilhete tiver vários jogos (por exemplo: Aposta A, Aposta B, Aposta C ou linhas numeradas), retorne cada jogo separadamente no array "games", na ordem em que aparecem.',
    '3. Ignore números de concurso, data, hora, valor em reais, código de barras, CPF, telefone ou número da lotérica — coloque no campo "numbers" apenas as dezenas apostadas de cada jogo.',
    '4. Em "ticketCode", extraia o código de controle / número do bilhete / autenticação se estiver legível (ex: código curto identificador); caso contrário retorne null.',
    '5. Se não houver nenhum jogo válido da Mega-Sena legível na imagem, retorne "games": [].',
  ].join('\n');

  // Model can be changed in Render with GEMINI_OCR_MODEL; if it is unavailable, a cheaper Flash-Lite is tried
  const models = [process.env.GEMINI_OCR_MODEL?.trim() || 'gemini-4-hydrogen', 'gemini-3.5-flash-lite'];
  let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
  let lastError: unknown = null;
  for (const model of models) {
    try {
      response = await ai.models.generateContent({
    model,
    contents: [
      {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      },
      prompt,
    ],
    config: {
      temperature: 0.1,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          ticketCode: {
            type: Type.STRING,
            nullable: true,
            description: 'Código de controle ou identificação do bilhete da Caixa, se legível.',
          },
          games: {
            type: Type.ARRAY,
            description: 'Lista de jogos reconhecidos no bilhete.',
            items: {
              type: Type.OBJECT,
              properties: {
                numbers: {
                  type: Type.ARRAY,
                  description: 'Dezenas selecionadas neste jogo (entre 6 e 15 inteiros de 1 a 60).',
                  items: {
                    type: Type.INTEGER,
                  },
                },
              },
              required: ['numbers'],
            },
          },
        },
        required: ['games'],
      },
    },
      });
      break;
    } catch (err) {
      lastError = err;
      // Model not available for this key: try the next one; any other error is real
      if (!/not found|404|not supported/i.test(String((err as Error)?.message ?? err))) throw err;
    }
  }
  if (!response) throw lastError instanceof Error ? lastError : new Error('Modelo de leitura de imagem indisponível.');

  const rawText = response.text?.trim();
  if (!rawText) {
    throw new Error('Não foi possível interpretar a resposta do reconhecimento da imagem.');
  }

  let parsed: { ticketCode?: string | null; games?: Array<{ numbers?: unknown[] }> };
  try {
    parsed = JSON.parse(rawText) as { ticketCode?: string | null; games?: Array<{ numbers?: unknown[] }> };
  } catch {
    throw new Error('Resposta inválida ao ler os números do bilhete.');
  }

  const sanitizedGames: number[][] = [];
  for (const game of parsed.games ?? []) {
    if (!Array.isArray(game?.numbers)) continue;
    const unique = [
      ...new Set(
        game.numbers
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 60)
      ),
    ].sort((a, b) => a - b);

    if (unique.length >= 6 && unique.length <= 15) {
      sanitizedGames.push(unique);
    }
  }

  if (sanitizedGames.length === 0) {
    throw new Error(
      'Nenhum jogo válido da Mega-Sena (6 a 15 dezenas entre 01 e 60) foi reconhecido nesta foto. Tente uma foto mais nítida ou com melhor enquadramento.'
    );
  }

  const ticketCode =
    typeof parsed.ticketCode === 'string' && parsed.ticketCode.trim().length > 0
      ? parsed.ticketCode.trim().slice(0, 60)
      : null;

  return {
    ticketCode,
    games: sanitizedGames,
  };
}
