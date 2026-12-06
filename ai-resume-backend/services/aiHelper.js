const { getGenAIInstance } = require("./KeyManager");

/**
 * Generates content using Gemini API with built-in retries and fallback models.
 * Handles 503 Service Unavailable, 429 Rate Limit, and overloaded states.
 * 
 * @param {string} prompt The full prompt text to send to the AI
 * @param {object} generationConfig Optional configuration overrides
 * @returns {Promise<object>} The raw result response from the generative model
 */
const generateContentWithFallback = async (prompt, generationConfig = {}) => {
  const primaryModel = process.env.GEMINI_MODEL || "gemini-2.5-flash";
  const fallbacks = [
    "gemini-2.5-flash-lite"
  ];
  
  // Build priority order of models to try
  const modelOrder = [...new Set([primaryModel, ...fallbacks])];
  
  let lastError = null;

  for (const modelName of modelOrder) {
    let delayMs = 1500;
    const maxRetries = 2;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[AI Helper] Querying ${modelName} (attempt ${attempt}/${maxRetries})...`);
        
        const model = getGenAIInstance().getGenerativeModel({
          model: modelName,
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 8192, // Use model's full capacity
            ...generationConfig
          }
        });

        const result = await model.generateContent(prompt, { timeout: 25000 });
        
        const candidate = result.response.candidates?.[0];
        if (candidate && candidate.finishReason !== "STOP") {
          console.warn(`[AI Helper] Warning: Model ${modelName} finished with reason: ${candidate.finishReason}`);
        }
        
        // Return if successful
        return result;
      } catch (error) {
        lastError = error;
        
        // Detect temporary failures
        const isTemporary = 
          error.message?.includes("503") || 
          error.message?.includes("Service Unavailable") || 
          error.message?.includes("429") || 
          error.message?.includes("Quota exceeded") ||
          error.message?.includes("Resource exhausted") ||
          error.message?.includes("overloaded");

        if (isTemporary && attempt < maxRetries) {
          console.warn(`[AI Helper] Temporary error on model ${modelName}: request failed. Retrying in ${delayMs}ms...`);
          await new Promise(resolve => setTimeout(resolve, delayMs));
          delayMs *= 2; // Exponential backoff
          continue;
        }

        // If not a temporary error or exhausted retries for this model, try next model in loop
        console.warn(`[AI Helper] Model ${modelName} generation failed or quota exceeded: request failed. Trying fallback...`);
        break;
      }
    }
  }

  if (process.env.NODE_ENV !== 'test') console.error('[aiHelper] All models failed:', lastError?.message);
  throw Object.assign(new Error(
    "Our AI service is temporarily unavailable. " +
    "Please try again in a moment. We apologize for the inconvenience."
  ), { statusCode: 503 });
};

/**
 * Extracts JSON from LLM output, stripping markdown formatting
 * and sanitizing any unescaped newlines within JSON strings.
 */
const escapeStringControlChars = (text) => {
  let inString = false;
  let isEscaped = false;
  let fixed = "";

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (char === '"' && !isEscaped) {
      inString = !inString;
    }

    if (char === '\\' && !isEscaped) {
      isEscaped = true;
    } else {
      isEscaped = false;
    }

    if (inString) {
      if (char === '\n') fixed += '\\n';
      else if (char === '\r') fixed += '\\r';
      else if (char === '\t') fixed += '\\t';
      else fixed += char;
    } else {
      fixed += char;
    }
  }
  return fixed;
};

const findBalancedJsonEnd = (text, startIndex) => {
  const open = text[startIndex];
  if (open !== '{' && open !== '[') return -1;
  const stack = [open];
  let inString = false;
  let isEscaped = false;

  for (let i = startIndex + 1; i < text.length; i++) {
    const char = text[i];

    if (inString) {
      if (isEscaped) {
        isEscaped = false;
      } else if (char === '\\') {
        isEscaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }

    if (char === '"') {
      inString = true;
    } else if (char === '{' || char === '[') {
      stack.push(char);
    } else if (char === '}' || char === ']') {
      const top = stack[stack.length - 1];
      if ((char === '}' && top === '{') || (char === ']' && top === '[')) {
        stack.pop();
        if (stack.length === 0) return i;
      } else {
        return -1;
      }
    }
  }
  return -1;
};

const extractBestJsonCandidate = (text) => {
  let best = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '{' && ch !== '[') continue;
    const end = findBalancedJsonEnd(text, i);
    if (end === -1) continue;
    const slice = text.slice(i, end + 1);
    const cleaned = escapeStringControlChars(slice);
    try {
      const parsed = JSON.parse(cleaned);
      // Prefer objects and larger payloads over tiny bracketed prose such as [1]
      const isObject = parsed !== null && !Array.isArray(parsed) && typeof parsed === 'object';
      const bestIsObject = best && best.isObject;
      if (
        !best ||
        (isObject && !bestIsObject) ||
        (isObject === bestIsObject && cleaned.length > best.cleaned.length)
      ) {
        best = { cleaned, isObject };
      }
      i = end;
    } catch {
      // Unparseable slice (e.g. prose {role} wrapping JSON); keep scanning inside
    }
  }
  return best ? best.cleaned : null;
};

const extractAndCleanJSON = (rawText) => {
  if (typeof rawText !== 'string') return '';
  const trimmed = rawText.trim();

  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fenceMatch;
  while ((fenceMatch = fenceRegex.exec(trimmed)) !== null) {
    const candidate = extractBestJsonCandidate(fenceMatch[1]);
    if (candidate !== null) return candidate;
  }

  const candidate = extractBestJsonCandidate(trimmed);
  if (candidate !== null) return candidate;

  const match = trimmed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
  return escapeStringControlChars(match ? match[0] : trimmed);
};

module.exports = {
  generateContentWithFallback,
  extractAndCleanJSON
};
