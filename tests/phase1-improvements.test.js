import { jest } from '@jest/globals';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI = 'mongodb://localhost:27017/calmweek_test';

const { contextCache, invalidateUserContext } = await import('../src/modules/ai/ai.context.service.js');

describe('Phase 1 Improvements', () => {
  beforeEach(() => {
    contextCache.clear();
  });

  describe('Context Cache (LRU + TTL & Invalidation)', () => {
    it('stores and retrieves cached personal context', () => {
      const key = 'user123:true:false:false';
      const data = { moodSummary: '[{"mood":"HAPPY"}]' };
      contextCache.set(key, data);

      expect(contextCache.get(key)).toEqual(data);
    });

    it('invalidates cache for specific user', () => {
      contextCache.set('user1:true:false:false', { mood: 1 });
      contextCache.set('user1:false:true:false', { assessment: 1 });
      contextCache.set('user2:true:false:false', { mood: 2 });

      invalidateUserContext('user1');

      expect(contextCache.get('user1:true:false:false')).toBeNull();
      expect(contextCache.get('user1:false:true:false')).toBeNull();
      expect(contextCache.get('user2:true:false:false')).toEqual({ mood: 2 });
    });

    it('expires items past TTL', () => {
      const key = 'user1:true:false:false';
      contextCache.set(key, { data: 'test' });
      const entry = contextCache.cache.get(key);
      if (entry) {
        entry.expiresAt = Date.now() - 1000;
      }
      expect(contextCache.get(key)).toBeNull();
    });
  });
});
