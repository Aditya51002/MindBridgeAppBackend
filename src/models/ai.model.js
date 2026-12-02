import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
  type: { type: String, enum: ['WELLNESS', 'STUDY_PLANNER', 'VOICE'], default: 'WELLNESS' },
  sessionId: { type: String, unique: true, sparse: true },
}, { timestamps: true });

const messageSchema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true, maxlength: 20000 },
  status: { type: String, enum: ['PENDING', 'COMPLETED', 'FAILED'], default: 'COMPLETED' },
  requestId: { type: String, maxlength: 100 },
  sources: { type: [mongoose.Schema.Types.Mixed], default: undefined },
  aiMetadata: { type: mongoose.Schema.Types.Mixed },
  errorCode: { type: String, maxlength: 80 },
  processingStartedAt: { type: Date },
  generatedAnswer: { type: String, maxlength: 20000 },
  generatedSources: { type: [mongoose.Schema.Types.Mixed] },
  generatedAiMetadata: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: { createdAt: true, updatedAt: false } });

conversationSchema.index({ userId: 1, updatedAt: -1 });
messageSchema.index({ conversationId: 1, createdAt: 1 });
messageSchema.index({ userId: 1, requestId: 1, role: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } });

export const Conversation = mongoose.models?.Conversation || mongoose.model('Conversation', conversationSchema);
export const ConversationMessage = mongoose.models?.ConversationMessage || mongoose.model('ConversationMessage', messageSchema);
