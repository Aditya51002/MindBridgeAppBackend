import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  title: { type: String, required: true, trim: true, maxlength: 200 },
}, { timestamps: true });

const messageSchema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  role: { type: String, enum: ['user', 'assistant'], required: true },
  content: { type: String, required: true, maxlength: 20000 },
}, { timestamps: { createdAt: true, updatedAt: false } });

conversationSchema.index({ userId: 1, updatedAt: -1 });
messageSchema.index({ conversationId: 1, createdAt: 1 });

export const Conversation = mongoose.models?.Conversation || mongoose.model('Conversation', conversationSchema);
export const ConversationMessage = mongoose.models?.ConversationMessage || mongoose.model('ConversationMessage', messageSchema);
