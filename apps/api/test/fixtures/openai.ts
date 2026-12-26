export type MockMode =
  'normal' | 'timeout' | 'error' | 'invalid_evidence' | 'refusal';

export function mockOpenAi(mode: MockMode, threshold = false) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const transport: typeof fetch = async (input, init) => {
    calls.push({
      url: input instanceof Request ? input.url : String(input),
      body: JSON.parse(String(init?.body)),
    });
    if (mode === 'timeout') {
      const signal = init?.signal;
      if (!signal) throw new Error('Expected an SDK timeout signal');
      await new Promise<never>((_, reject) => {
        if (signal.aborted) reject(signal.reason);
        else
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          });
      });
    }
    if (mode === 'error') {
      return Response.json(
        { error: { message: 'private upstream diagnostic' } },
        { status: 503 },
      );
    }

    const response = {
      recommendations: [
        {
          title: 'Inspect the ventilation schedule',
          action:
            'Compare the warm hourly average with the configured limit and confirm conditions at the device.',
          evidenceIds:
            mode === 'invalid_evidence'
              ? ['R999']
              : threshold
                ? ['R1', 'T1']
                : ['R1'],
        },
      ],
      limitations: ['Hourly averages cannot confirm a sustained breach.'],
    };

    return Response.json({
      id: 'resp_local_test',
      model: 'gpt-6.1-terra-test',
      object: 'response',
      status: 'completed',
      output: [
        {
          type: 'message',
          role: 'assistant',
          status: 'completed',
          id: 'msg_local_test',
          content:
            mode === 'refusal'
              ? [{ type: 'refusal', refusal: 'Test refusal' }]
              : [
                  {
                    type: 'output_text',
                    text: JSON.stringify(response),
                    annotations: [],
                  },
                ],
        },
      ],
    });
  };
  return { transport, calls };
}
