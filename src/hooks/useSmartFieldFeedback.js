import { useState, useEffect, useRef } from 'react';
import { apiClient } from '@/api/apiClient';

const criterionPrompts = {
  meeting_expectations: `You are evaluating whether the following text, written for a performance objective's "Meeting Expectations" evaluation criterion, is Specific, Measurable, and Time-bound (SMT). It should clearly describe WHAT the employee needs to deliver, HOW success will be measured, and by WHEN.`,
  exceeds_expectations: `You are evaluating whether the following text, written for a performance objective's "Exceeding Expectations" evaluation criterion, is Specific, Measurable, and Time-bound (SMT). It should clearly describe WHAT additional delivery is required beyond the baseline, HOW that will be measured, and by WHEN.`,
  outstanding: `You are evaluating whether the following text, written for a performance objective's "Outstanding" evaluation criterion, is Specific, Measurable, and Time-bound (SMT). It should clearly describe WHAT exceptional delivery looks like, HOW that will be measured, and by WHEN.`,
};

/**
 * Debounced LLM feedback hook for an evaluation criteria field.
 * @param {string} value - The current text value of the field
 * @param {'meeting_expectations'|'exceeds_expectations'|'outstanding'} criterion
 * @param {number} delay - Debounce delay in ms (default 800)
 */
export function useSmartFieldFeedback(value, criterion, delay = 800) {
  const [feedback, setFeedback] = useState(null); // { ok: bool, message: string }
  const [loading, setLoading] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);

    if (!value || value.trim().length < 10) {
      setFeedback(null);
      setLoading(false);
      return;
    }

    setLoading(true);

    timerRef.current = setTimeout(async () => {
      const result = await apiClient.integrations.Core.InvokeLLM({
        prompt: `${criterionPrompts[criterion]}

Text to evaluate: "${value}"

Respond with:
- "ok": true if the text is sufficiently Specific, Measurable, and Time-bound, false if it is not
- "message": if ok is false, provide a short, friendly, actionable suggestion (1–2 sentences max) explaining what SMT element is missing and how to improve it. If ok is true, leave message as an empty string.`,
        response_json_schema: {
          type: 'object',
          properties: {
            ok: { type: 'boolean' },
            message: { type: 'string' },
          },
        },
      });

      setFeedback(result);
      setLoading(false);
    }, delay);

    return () => clearTimeout(timerRef.current);
  }, [value, criterion]);

  return { feedback, loading };
}