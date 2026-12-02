import { ConversationMessage } from '../src/models/ai.model.js';

describe('AI request idempotency index', () => {
  test('enforces one message per user, request ID, and role', () => {
    const index = ConversationMessage.schema.indexes().find(([fields]) =>
      fields.userId === 1 && fields.requestId === 1 && fields.role === 1
    );
    expect(index).toBeDefined();
    expect(index[1]).toMatchObject({
      unique: true,
      partialFilterExpression: { requestId: { $type: 'string' } },
    });
  });
});
