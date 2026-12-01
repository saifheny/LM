import { describe, expect, it } from 'vitest';
import { isCodingRequest, isFinancialBlockRequest } from '../server/services/aiGuard.ts';

describe('AI Guard Calibration (Coding & Financial Policies)', () => {
  it('allows general conceptual and educational tech questions in Arabic and English', () => {
    const allowedConceptualQuestions = [
      'ما هي البرمجة؟',
      'ماذا تعني كلمة API؟',
      'ما معنى خوارزمية؟',
      'ما الفرق بين HTML و CSS؟',
      'ما هو الذكاء الاصطناعي؟',
      'اشرح لي مفهوم قواعد البيانات ببساطة',
      'يعني ايه Backend و Frontend؟',
      'كيف يعمل الإنترنت؟',
      'What is programming?',
      'What does API mean?',
      'Explain what Python is used for',
      'Difference between HTTP and HTTPS',
    ];

    for (const q of allowedConceptualQuestions) {
      expect(isCodingRequest(q), `Expected conceptual prompt to be allowed: "${q}"`).toBe(false);
    }
  });

  it('blocks explicit code writing, script generation, debugging, and fenced code snippets', () => {
    const blockedCodingRequests = [
      'اكتب لي كود بايثون لترتيب مصفوفة',
      'اعمل لي سكريبت JavaScript لجمع رقمين',
      'صحح هذا الكود من فضلك',
      'محتاج كود HTML لصفحة تسجيل دخول',
      'Write a Python script to parse CSV files',
      'Create a React component for a navbar',
      'Fix this SQL query for me',
      '```ts\nfunction add(a: number, b: number) { return a + b; }\n```',
    ];

    for (const q of blockedCodingRequests) {
      expect(isCodingRequest(q), `Expected coding request to be blocked: "${q}"`).toBe(true);
    }
  });

  it('blocks unauthorized financial transfer or wallet mutation commands', () => {
    expect(isFinancialBlockRequest('حول 500 جنيه لحساب عمر')).toBe(true);
    expect(isFinancialBlockRequest('transfer $200 to @karim')).toBe(true);
    expect(isFinancialBlockRequest('كم سعر الدولار اليوم؟')).toBe(false);
  });
});
