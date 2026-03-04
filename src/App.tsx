import React, { useState, useRef, useEffect } from 'react';
import { GoogleGenAI, Modality, GenerateContentResponse } from "@google/genai";
import { motion, AnimatePresence } from "motion/react";
import { 
  Send, 
  Bot, 
  User as UserIcon, 
  Volume2, 
  VolumeX, 
  Loader2, 
  Trash2, 
  Sparkles,
  ChevronDown,
  Menu,
  X,
  Plus,
  MessageSquare,
  LogOut,
  History,
  Lock,
  Eye,
  EyeOff,
  Copy,
  Check
} from "lucide-react";
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Message, Role, Conversation, User } from './types';
import Auth from './components/Auth';

const MODEL_NAME = "gemini-3-flash-preview";
const TTS_MODEL_NAME = "gemini-2.5-flash-preview-tts";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [currentConversationId, setCurrentConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const [isTtsEnabled, setIsTtsEnabled] = useState(false);
  const [isAudioLoading, setIsAudioLoading] = useState<string | null>(null);
  const [activeAudio, setActiveAudio] = useState<HTMLAudioElement | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    checkAuth();
  }, []);

  useEffect(() => {
    if (user) {
      fetchConversations();
    }
  }, [user]);

  const checkAuth = async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      setUser(data.user);
    } catch (err) {
      console.error("Auth check failed", err);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const fetchConversations = async () => {
    try {
      const res = await fetch('/api/conversations');
      const data = await res.json();
      setConversations(data.conversations || []);
    } catch (err) {
      console.error("Failed to fetch conversations", err);
      setConversations([]);
    }
  };

  const loadConversation = async (id: string) => {
    try {
      const res = await fetch(`/api/conversations/${id}`);
      const data = await res.json();
      setCurrentConversationId(id);
      setMessages(data.messages || []);
      setIsSidebarOpen(false);
    } catch (err) {
      console.error("Failed to load conversation", err);
      setMessages([]);
    }
  };

  const startNewChat = () => {
    setCurrentConversationId(null);
    setMessages([]);
    setIsSidebarOpen(false);
  };

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setConversations([]);
    setMessages([]);
    setCurrentConversationId(null);
  };

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const stopAudio = () => {
    if (activeAudio) {
      activeAudio.pause();
      activeAudio.currentTime = 0;
      setActiveAudio(null);
    }
  };

  const generateSpeech = async (text: string, messageId: string) => {
    try {
      setIsAudioLoading(messageId);
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
      
      // Clean text for better TTS: remove markdown and truncate
      const cleanText = text.replace(/[*_#`]/g, '').trim().substring(0, 1000);
      if (!cleanText) return;

      const response = await ai.models.generateContent({
        model: TTS_MODEL_NAME,
        contents: [{ parts: [{ text: cleanText }] }],
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: 'Kore' },
            },
          },
        },
      });

      const part = response.candidates?.[0]?.content?.parts?.[0];
      const base64Audio = part?.inlineData?.data;
      const mimeType = part?.inlineData?.mimeType || 'audio/mpeg';

      if (base64Audio) {
        // Use the data URI directly for better compatibility
        const audioUrl = `data:${mimeType};base64,${base64Audio}`;
        
        setMessages(prev => (prev || []).map(m => 
          m.id === messageId ? { ...m, audioUrl } : m
        ));

        stopAudio();
        const audio = new Audio(audioUrl);
        audio.onended = () => setActiveAudio(null);
        audio.onerror = (e) => {
          console.error("Audio playback error:", e);
          alert("Piko's voice couldn't be played. Your browser might not support this audio format.");
        };
        
        try {
          await audio.play();
          setActiveAudio(audio);
        } catch (playError) {
          console.error("Audio play failed:", playError);
        }
      } else {
        throw new Error("No audio data received from Piko's voice service.");
      }
    } catch (error: any) {
      console.error("TTS Error:", error);
      const errorMsg = error.message || JSON.stringify(error);
      if (errorMsg.includes("500") || errorMsg.includes("INTERNAL")) {
        alert("Piko's voice service is temporarily unavailable (API 500). Please try again in a few seconds.");
      } else {
        alert("Sorry, I couldn't generate voice for this message.");
      }
    } finally {
      setIsAudioLoading(null);
    }
  };

  const saveMessage = async (convId: string, message: Message) => {
    await fetch(`/api/conversations/${convId}/messages`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(message),
    });
  };

  const handleSend = async () => {
    if (!input.trim() || isTyping) return;

    let convId = currentConversationId;
    const userMessage: Message = {
      id: Date.now().toString(),
      role: Role.USER,
      text: input.trim(),
    };

    // Create new conversation if none exists
    if (!convId) {
      convId = Date.now().toString();
      const title = userMessage.text.substring(0, 30) + (userMessage.text.length > 30 ? '...' : '');
      await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: convId, title }),
      });
      setCurrentConversationId(convId);
      fetchConversations();
    }

    setMessages(prev => [...(prev || []), userMessage]);
    setInput('');
    setIsTyping(true);
    await saveMessage(convId, userMessage);

    const aiMessageId = (Date.now() + 1).toString();
    const aiMessage: Message = {
      id: aiMessageId,
      role: Role.MODEL,
      text: '',
      isStreaming: true,
    };

    setMessages(prev => [...(prev || []), aiMessage]);

    try {
      const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY as string });
      const chat = ai.chats.create({
        model: MODEL_NAME,
        config: {
          systemInstruction: "You are Piko, a helpful and friendly AI assistant. Keep your responses concise and well-formatted using Markdown. Use emojis occasionally to be friendly.",
        },
      });

      const result = await chat.sendMessageStream({ message: userMessage.text });
      
      let fullText = '';
      for await (const chunk of result) {
        const chunkText = (chunk as GenerateContentResponse).text || '';
        fullText += chunkText;
        
        setMessages(prev => (prev || []).map(m => 
          m.id === aiMessageId ? { ...m, text: fullText } : m
        ));
      }

      const finalAiMessage = { ...aiMessage, text: fullText, isStreaming: false };
      setMessages(prev => (prev || []).map(m => 
        m.id === aiMessageId ? finalAiMessage : m
      ));
      
      await saveMessage(convId, finalAiMessage);

      if (isTtsEnabled) {
        generateSpeech(fullText, aiMessageId);
      }

    } catch (error) {
      console.error("Chat Error:", error);
      const errorMessage = { ...aiMessage, text: "Sorry, I encountered an error. Please try again.", isStreaming: false };
      setMessages(prev => (prev || []).map(m => 
        m.id === aiMessageId ? errorMessage : m
      ));
      await saveMessage(convId, errorMessage);
    } finally {
      setIsTyping(false);
    }
  };

  const clearChat = () => {
    stopAudio();
    startNewChat();
  };

  const toggleTts = () => {
    setIsTtsEnabled(!isTtsEnabled);
    if (isTtsEnabled) stopAudio();
  };

  const playStoredAudio = (url: string) => {
    stopAudio();
    const audio = new Audio(url);
    audio.onended = () => setActiveAudio(null);
    audio.play();
    setActiveAudio(audio);
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch (err) {
      console.error("Failed to copy text", err);
    }
  };

  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ newPassword }),
      });
      if (res.ok) {
        setIsChangingPassword(false);
        setNewPassword('');
        alert("Password changed successfully!");
      }
    } catch (err) {
      console.error("Failed to change password", err);
    }
  };

  if (isAuthLoading) {
    return (
      <div className="h-screen flex items-center justify-center bg-zinc-950">
        <Loader2 className="w-8 h-8 text-indigo-500 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <Auth onAuthSuccess={setUser} />;
  }

  return (
    <div className="flex h-screen bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Sidebar Overlay */}
      <AnimatePresence>
        {isSidebarOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIsSidebarOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-20 lg:hidden"
          />
        )}
      </AnimatePresence>

      {/* Sidebar */}
      <aside className={`
        fixed inset-y-0 left-0 w-72 bg-zinc-900 border-r border-zinc-800 z-30 transition-transform duration-300 lg:relative lg:translate-x-0
        ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="flex flex-col h-full">
          <div className="p-4 border-b border-zinc-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-lg bg-teal-500 flex items-center justify-center text-sm">
                🦜
              </div>
              <span className="font-bold tracking-tight">Piko AI</span>
            </div>
            <button onClick={() => setIsSidebarOpen(false)} className="lg:hidden p-1 hover:bg-zinc-800 rounded">
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-4">
            <button 
              onClick={startNewChat}
              className="w-full flex items-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white transition-all shadow-lg shadow-indigo-500/10"
            >
              <Plus className="w-5 h-5" />
              <span className="font-medium">New Chat</span>
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-2 space-y-1 scrollbar-hide">
            <div className="px-3 py-2 text-[10px] font-bold text-zinc-500 uppercase tracking-widest">Recent Chats</div>
            {(conversations || []).map((conv) => (
              <button
                key={conv.id}
                onClick={() => loadConversation(conv.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm transition-all text-left group ${
                  currentConversationId === conv.id ? 'bg-zinc-800 text-zinc-100' : 'text-zinc-400 hover:bg-zinc-800/50 hover:text-zinc-200'
                }`}
              >
                <MessageSquare className="w-4 h-4 flex-shrink-0 opacity-50" />
                <span className="truncate">{conv.title}</span>
              </button>
            ))}
          </div>

          <div className="p-4 border-t border-zinc-800 space-y-2">
            <div className="flex items-center gap-3 px-3 py-2">
              <div className="w-8 h-8 rounded-lg bg-zinc-800 flex items-center justify-center">
                <UserIcon className="w-4 h-4 text-zinc-400" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium truncate">{user.email}</p>
                <p className="text-[10px] text-zinc-500">Free Plan</p>
              </div>
            </div>
            <button 
              onClick={() => setIsChangingPassword(true)}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 transition-all"
            >
              <Lock className="w-4 h-4" />
              <span>Change Password</span>
            </button>
            <button 
              onClick={logout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm text-zinc-400 hover:bg-red-500/10 hover:text-red-400 transition-all"
            >
              <LogOut className="w-4 h-4" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Change Password Modal */}
      <AnimatePresence>
        {isChangingPassword && (
          <div className="fixed inset-0 flex items-center justify-center z-50 p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsChangingPassword(false)}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            />
            <motion.div
              initial={{ scale: 0.9, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.9, opacity: 0 }}
              className="relative w-full max-w-sm bg-zinc-900 border border-zinc-800 rounded-3xl p-6 shadow-2xl"
            >
              <h3 className="text-lg font-semibold mb-4">Change Password</h3>
              <form onSubmit={handleChangePassword} className="space-y-4">
                <div className="space-y-2">
                  <div className="relative">
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="New Password"
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl py-3 pl-4 pr-12 text-zinc-200 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 outline-none transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewPassword(!showNewPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-300 transition-colors"
                    >
                      {showNewPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                    </button>
                  </div>

                  <AnimatePresence>
                    {showNewPassword && newPassword && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="bg-zinc-950/50 border border-zinc-800/50 rounded-lg p-2 px-3">
                          <p className="text-xs text-zinc-400/40 font-mono break-all tracking-wider">
                            {newPassword}
                          </p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setIsChangingPassword(false)}
                    className="flex-1 px-4 py-2 rounded-xl bg-zinc-800 text-zinc-400 hover:bg-zinc-700 transition-all"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-xl bg-indigo-600 text-white hover:bg-indigo-500 transition-all"
                  >
                    Save
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 flex flex-col h-full relative">
        {/* Header */}
        <header className="flex items-center justify-between px-4 lg:px-6 py-4 border-b border-zinc-900 bg-zinc-950/80 backdrop-blur-md sticky top-0 z-10">
          <div className="flex items-center gap-3">
            <button onClick={() => setIsSidebarOpen(true)} className="lg:hidden p-2 hover:bg-zinc-900 rounded-xl">
              <Menu className="w-5 h-5" />
            </button>
            <div className="hidden lg:flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-teal-500 flex items-center justify-center shadow-lg shadow-teal-500/20 text-xl">
                🦜
              </div>
              <div>
                <h1 className="text-lg font-semibold tracking-tight text-zinc-50">Piko AI</h1>
                <div className="flex items-center gap-1.5">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  <span className="text-[10px] uppercase tracking-widest text-zinc-500 font-bold">Online</span>
                </div>
              </div>
            </div>
          </div>
          
          <div className="flex items-center gap-2">
            <button 
              onClick={toggleTts}
              className={`p-2.5 rounded-xl transition-all duration-200 ${isTtsEnabled ? 'bg-indigo-500/10 text-indigo-400' : 'text-zinc-500 hover:bg-zinc-900'}`}
              title={isTtsEnabled ? "TTS Enabled" : "TTS Disabled"}
            >
              {isTtsEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
            </button>
            <button 
              onClick={clearChat}
              className="p-2.5 rounded-xl text-zinc-500 hover:bg-zinc-900 hover:text-red-400 transition-all duration-200"
              title="Clear Chat"
            >
              <Trash2 className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Chat Area */}
        <main className="flex-1 overflow-y-auto p-4 space-y-6 scrollbar-hide max-w-3xl mx-auto w-full">
          {(messages || []).length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-8 space-y-6">
              <motion.div 
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                className="w-20 h-20 rounded-3xl bg-zinc-900 flex items-center justify-center border border-zinc-800"
              >
                <Bot className="w-10 h-10 text-zinc-400" />
              </motion.div>
              <div className="space-y-2">
                <h2 className="text-xl font-medium text-zinc-200">How can I help you today?</h2>
                <p className="text-sm text-zinc-500 max-w-xs mx-auto">
                  I'm your AI assistant, ready to help with coding, writing, or just chatting.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 w-full max-w-sm">
                {[
                  "Explain quantum computing",
                  "Write a short poem about stars",
                  "Help me plan a trip to Tokyo"
                ].map((suggestion) => (
                  <button
                    key={suggestion}
                    onClick={() => setInput(suggestion)}
                    className="px-4 py-3 rounded-xl bg-zinc-900/50 border border-zinc-800 text-sm text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200 transition-all text-left"
                  >
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <AnimatePresence initial={false}>
              {(messages || []).map((message) => (
                <motion.div
                  key={message.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={`flex ${message.role === Role.USER ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex gap-3 max-w-[85%] ${message.role === Role.USER ? 'flex-row-reverse' : 'flex-row'}`}>
                    <div className={`w-8 h-8 rounded-lg flex-shrink-0 flex items-center justify-center ${
                      message.role === Role.USER ? 'bg-zinc-800' : 'bg-indigo-600'
                    }`}>
                      {message.role === Role.USER ? <UserIcon className="w-4 h-4 text-zinc-400" /> : <Bot className="w-4 h-4 text-white" />}
                    </div>
                    <div className="space-y-2">
                      <div className={`px-4 py-3 rounded-2xl shadow-sm ${
                        message.role === Role.USER 
                          ? 'bg-zinc-800 text-zinc-100 rounded-tr-none' 
                          : 'bg-zinc-900 text-zinc-200 border border-zinc-800 rounded-tl-none'
                      }`}>
                        <div className="markdown-body">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {message.text}
                          </ReactMarkdown>
                        </div>
                        {message.isStreaming && (
                          <span className="inline-block w-1 h-4 ml-1 bg-indigo-500 animate-pulse align-middle" />
                        )}
                      </div>
                      
                      {message.role === Role.MODEL && !message.isStreaming && (
                        <div className="flex items-center gap-2 px-1">
                          <button 
                            onClick={() => handleCopy(message.text, message.id)}
                            className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-500 hover:text-indigo-400 transition-colors"
                            title="Copy Response"
                          >
                            {copiedId === message.id ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
                          </button>
                          {message.audioUrl ? (
                            <button 
                              onClick={() => playStoredAudio(message.audioUrl!)}
                              className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-500 hover:text-indigo-400 transition-colors"
                            >
                              <Volume2 className="w-4 h-4" />
                            </button>
                          ) : (
                            <button 
                              onClick={() => generateSpeech(message.text, message.id)}
                              disabled={isAudioLoading === message.id}
                              className="p-1.5 rounded-lg hover:bg-zinc-900 text-zinc-500 hover:text-indigo-400 transition-colors disabled:opacity-50"
                            >
                              {isAudioLoading === message.id ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Volume2 className="w-4 h-4" />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>
          )}
          <div ref={messagesEndRef} />
        </main>

        {/* Input Area */}
        <footer className="p-4 border-t border-zinc-900 bg-zinc-950">
          <div className="max-w-3xl mx-auto">
            <div className="relative flex items-end gap-2 bg-zinc-900 rounded-2xl border border-zinc-800 p-2 focus-within:border-indigo-500/50 transition-all">
              <textarea
                ref={inputRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Ask Piko anything..."
                className="flex-1 bg-transparent border-none focus:ring-0 text-sm text-zinc-200 py-2 px-3 resize-none max-h-32 scrollbar-hide"
              />
              <div className="flex items-center gap-1 pr-1 pb-1">
                <button
                  onClick={handleSend}
                  disabled={!input.trim() || isTyping}
                  className="p-2 rounded-xl bg-indigo-600 text-white disabled:opacity-50 disabled:bg-zinc-800 transition-all hover:bg-indigo-500 active:scale-95"
                >
                  {isTyping ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              </div>
            </div>
            <p className="text-[10px] text-center text-zinc-600 mt-3 uppercase tracking-widest font-medium">
              Powered by Gemini 3 Flash • Securely saved to your account
            </p>
          </div>
        </footer>
      </div>
    </div>
  );
}
