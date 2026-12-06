// GoogleGenerativeAI imported within aiHelper if needed.
const { generateContentWithFallback, extractAndCleanJSON } = require('./aiHelper');
const { prepareBoundedText } = require('./rebuildInput');
const { validateFeatureOutput } = require('./OutputValidator');

/**
 * Service to generate cold emails and LinkedIn messages using Gemini AI
 */
class OutreachService {
  async generateOutreachContent(user, data) {
    try {
      const { targetRole, companyName, tone = 'professional', resumeText } = data;
      const prepared = typeof resumeText === 'string' && resumeText.trim()
        ? prepareBoundedText(resumeText, { label: 'Resume' })
        : { text: 'No resume provided.', isTruncated: false, truncationNotice: null };

      const prompt = `
        You are an expert career coach and networking strategist.
        Create a cold outreach package for a candidate trying to connect with professionals or recruiters.
        
        Candidate Name: ${user.name}
        Target Role: ${targetRole}
        Target Company: ${companyName}
        Tone: ${tone}

        Candidate Resume:
        """
        ${prepared.text}
        """

        Please provide:
        1. A compelling Email Subject Line
        2. A concise, professional Cold Email Body (under 150 words)
        3. A short LinkedIn Connection Request Message (under 300 characters)

        STRICT INSTRUCTION: Base your outreach strictly on the candidate's actual experience and skills from the resume provided above. Do NOT invent or hallucinate skills, tools, metrics, or projects. If a specific skill isn't in the resume, don't mention it.

        Format the response in JSON with the following keys:
        - emailSubject
        - emailBody
        - linkedinMessage
      `;

      const result = await generateContentWithFallback(prompt);
      const responseText = result.response.text();
      const cleaned = extractAndCleanJSON(responseText);
      const parsed = JSON.parse(cleaned);

      const validation = validateFeatureOutput('outreach', parsed, { resumeText: prepared.text });
      if (!validation.valid) {
        throw Object.assign(new Error(`Outreach output validation failed: ${validation.error}`), { statusCode: 502 });
      }

      return {
        ...validation.sanitizedOutput,
        ...(prepared.isTruncated ? { isTruncated: true, truncationNotice: prepared.truncationNotice } : {})
      };
    } catch (error) {
      if (process.env.NODE_ENV !== 'test') {
        console.error('Outreach Generation Error:', error.message);
      }
      if (error.statusCode) throw error;
      throw Object.assign(new Error('Failed to generate outreach content'), { statusCode: 502 });
    }
  }
}

module.exports = new OutreachService();
