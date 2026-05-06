// app/page.tsx
'use client';

import { useState, useRef, useEffect } from 'react';
import { Send, Bot, User, Loader2, Trash2, Menu, Plus } from 'lucide-react';

interface Message {
  id: string;
  role: 'user' | 'system';
  content: string;
  timestamp: Date;
}

interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  createdAt: Date;
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('chat-conversations');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          // 转换日期字符串回Date对象
          return parsed.map((conv: any) => ({
            ...conv,
            createdAt: new Date(conv.createdAt),
            messages: conv.messages.map((msg: any) => ({
              ...msg,
              timestamp: new Date(msg.timestamp),
            })),
          }));
        } catch (e) {
          console.error('Failed to parse saved conversations', e);
        }
      }
    }
    return [
      {
        id: 'default',
        title: '新对话',
        messages: [],
        createdAt: new Date(),
      },
    ];
  });

  const [currentConversationId, setCurrentConversationId] = useState<string>('default');
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const currentConversation = conversations.find((c) => c.id === currentConversationId) || conversations[0];
  const messages = currentConversation?.messages || [];

  // 保存会话到 localStorage
  useEffect(() => {
    localStorage.setItem('chat-conversations', JSON.stringify(conversations));
  }, [conversations]);

  // 自动滚动到底部
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // 自动调整文本框高度
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 200)}px`;
    }
  }, [input]);

  // 创建新对话
  const createNewConversation = () => {
    const newId = Date.now().toString();
    const newConversation: Conversation = {
      id: newId,
      title: '新对话',
      messages: [],
      createdAt: new Date(),
    };
    setConversations((prev) => [newConversation, ...prev]);
    setCurrentConversationId(newId);
    setIsSidebarOpen(false);
  };

  // 删除对话
  const deleteConversation = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (conversations.length === 1) {
      // 如果是最后一个对话，创建一个新的
      createNewConversation();
      setConversations((prev) => prev.filter((c) => c.id !== id));
    } else {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (currentConversationId === id) {
        const remaining = conversations.filter((c) => c.id !== id);
        setCurrentConversationId(remaining[0]?.id || '');
      }
    }
  };

  // 更新对话标题（基于第一条用户消息）
  const updateConversationTitle = (conversationId: string, userMessage: string) => {
    setConversations((prev) =>
      prev.map((conv) => {
        if (conv.id === conversationId && conv.title === '新对话') {
          const newTitle = userMessage.slice(0, 30) + (userMessage.length > 30 ? '...' : '');
          return { ...conv, title: newTitle };
        }
        return conv;
      }),
    );
  };

  // 发送消息
  const sendMessage = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: input.trim(),
      timestamp: new Date(),
    };

    // 添加用户消息
    setConversations((prev) =>
      prev.map((conv) => (conv.id === currentConversationId ? { ...conv, messages: [...conv.messages, userMessage] } : conv)),
    );

    // 更新对话标题
    updateConversationTitle(currentConversationId, userMessage.content);

    setInput('');
    setIsLoading(true);

    // 创建助手消息占位符
    const assistantMessageId = (Date.now() + 1).toString();
    const assistantMessage: Message = {
      id: assistantMessageId,
      role: 'system',
      content: '',
      timestamp: new Date(),
    };

    setConversations((prev) =>
      prev.map((conv) => (conv.id === currentConversationId ? { ...conv, messages: [...conv.messages, assistantMessage] } : conv)),
    );

    abortControllerRef.current = new AbortController();

    try {
      const response = await fetch('/api/v1/generate/bystream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messages: [...messages, userMessage].map((m) => ({
            // role: m.role,
            title: m.content,
          })),
        }),
        signal: abortControllerRef.current.signal,
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No reader available');
      }

      let accumulatedContent = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);
            if (data === '[DONE]') continue;
            try {
              const parsed = JSON.parse(data);
              if (parsed.content) {
                accumulatedContent += parsed.content;
                // 实时更新消息内容
                setConversations((prev) =>
                  prev.map((conv) =>
                    conv.id === currentConversationId
                      ? {
                          ...conv,
                          messages: conv.messages.map((msg) => (msg.id === assistantMessageId ? { ...msg, content: accumulatedContent } : msg)),
                        }
                      : conv,
                  ),
                );
              }
            } catch (e) {
              console.error('Failed to parse chunk', e);
            }
          }
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        console.log('Request aborted');
      } else {
        console.error('Failed to send message:', error);
        // 添加错误提示
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === currentConversationId
              ? {
                  ...conv,
                  messages: conv.messages.map((msg) => (msg.id === assistantMessageId ? { ...msg, content: '抱歉，发生了错误。请稍后重试。' } : msg)),
                }
              : conv,
          ),
        );
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  // 停止生成
  const stopGeneration = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsLoading(false);
    }
  };

  // 处理键盘事件
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  // 格式化时间
  const formatTime = (date: Date) => {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className='flex h-screen bg-gradient-to-br from-gray-50 to-gray-100 dark:from-gray-900 dark:to-gray-800'>
      {/* 移动端遮罩层 */}
      {isSidebarOpen && <div className='fixed inset-0 bg-black/50 z-20 md:hidden' onClick={() => setIsSidebarOpen(false)} />}

      {/* 侧边栏 */}
      <aside
        className={`
          fixed md:relative z-30 w-80 h-full bg-white dark:bg-gray-900 border-r border-gray-200 dark:border-gray-700
          transform transition-transform duration-300 ease-in-out
          ${isSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
          md:translate-x-0 flex flex-col
        `}>
        <div className='p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between'>
          <h1 className='text-xl font-bold bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent'>AI Chat</h1>
          <button
            onClick={createNewConversation}
            className='p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors'
            title='NEW ARTICLE'>
            <Plus className='w-5 h-5' />
          </button>
        </div>

        <div className='flex-1 overflow-y-auto py-2'>
          {conversations.map((conv) => (
            <div
              key={conv.id}
              onClick={() => {
                setCurrentConversationId(conv.id);
                setIsSidebarOpen(false);
              }}
              className={`
                group flex items-center justify-between px-4 py-3 mx-2 rounded-lg cursor-pointer transition-colors
                ${
                  currentConversationId === conv.id
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400'
                    : 'hover:bg-gray-100 dark:hover:bg-gray-800'
                }
              `}>
              <div className='flex-1 min-w-0'>
                <p className='text-sm font-medium truncate'>{conv.title}</p>
                <p className='text-xs text-gray-500 dark:text-gray-400'>{conv.messages.length} ARTICLES</p>
              </div>
              <button
                onClick={(e) => deleteConversation(conv.id, e)}
                className='opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 transition-all'>
                <Trash2 className='w-4 h-4 text-gray-500' />
              </button>
            </div>
          ))}
        </div>
      </aside>

      {/* 主聊天区域 */}
      <main className='flex-1 flex flex-col h-full overflow-hidden'>
        {/* 顶部栏 */}
        <div className='h-14 border-b border-gray-200 dark:border-gray-700 flex items-center px-4 bg-white/50 dark:bg-gray-900/50 backdrop-blur-sm'>
          <button onClick={() => setIsSidebarOpen(true)} className='p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 md:hidden'>
            <Menu className='w-5 h-5' />
          </button>
          <div className='flex-1 text-center'>
            <h2 className='font-medium truncate'>{currentConversation?.title || 'AI Generate'}</h2>
          </div>
        </div>

        {/* 消息列表 */}
        <div className='flex-1 overflow-y-auto px-4 py-6'>
          {messages.length === 0 ? (
            <div className='h-full flex flex-col items-center justify-center text-center'>
              <div className='w-16 h-16 mb-4 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center'>
                <Bot className='w-8 h-8 text-white' />
              </div>
              <h3 className='text-xl font-semibold mb-2'>Begin </h3>
              <p className='text-gray-500 dark:text-gray-400 max-w-md'>I'm a AI Writer.</p>
            </div>
          ) : (
            <div className='max-w-3xl mx-auto space-y-4'>
              {messages.map((message) => (
                <div key={message.id} className={`flex gap-3 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {message.role === 'system' && (
                    <div className='flex-shrink-0 w-8 h-8 rounded-full bg-gradient-to-br from-blue-500 to-purple-500 flex items-center justify-center'>
                      <Bot className='w-4 h-4 text-white' />
                    </div>
                  )}
                  <div
                    className={`
                      max-w-[80%] rounded-2xl px-4 py-3
                      ${
                        message.role === 'user'
                          ? 'bg-blue-600 text-white'
                          : 'bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-200 shadow-sm border border-gray-200 dark:border-gray-700'
                      }
                    `}>
                    <div className='whitespace-pre-wrap break-words'>
                      {message.content ||
                        (message.role === 'system' && isLoading && message.content === '' ? (
                          <div className='flex items-center gap-1'>
                            <div className='w-2 h-2 bg-gray-400 rounded-full animate-bounce' style={{ animationDelay: '0ms' }} />
                            <div className='w-2 h-2 bg-gray-400 rounded-full animate-bounce' style={{ animationDelay: '150ms' }} />
                            <div className='w-2 h-2 bg-gray-400 rounded-full animate-bounce' style={{ animationDelay: '300ms' }} />
                          </div>
                        ) : (
                          message.content
                        ))}
                    </div>
                    <div className={`text-xs mt-1 ${message.role === 'user' ? 'text-blue-200' : 'text-gray-400 dark:text-gray-500'}`}>
                      {formatTime(message.timestamp)}
                    </div>
                  </div>
                  {message.role === 'user' && (
                    <div className='flex-shrink-0 w-8 h-8 rounded-full bg-gray-400 dark:bg-gray-600 flex items-center justify-center'>
                      <User className='w-4 h-4 text-white' />
                    </div>
                  )}
                </div>
              ))}
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>

        {/* 输入区域 */}
        <div className='border-t border-gray-200 dark:border-gray-700 bg-white/50 dark:bg-gray-900/50 backdrop-blur-sm p-4'>
          <div className='max-w-3xl mx-auto'>
            <div className='flex gap-2 items-end'>
              <div className='flex-1 relative'>
                <textarea
                  ref={textareaRef}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder='输入消息... (Shift+Enter 换行)'
                  rows={1}
                  className='w-full resize-none rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 px-4 py-3 pr-12 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent transition-all'
                  disabled={isLoading}
                />
              </div>
              {isLoading ? (
                <button
                  onClick={stopGeneration}
                  className='px-4 py-3 rounded-xl bg-red-500 hover:bg-red-600 text-white transition-colors flex items-center gap-2'>
                  <Loader2 className='w-5 h-5 animate-spin' />
                  <span className='hidden sm:inline'>停止</span>
                </button>
              ) : (
                <button
                  onClick={sendMessage}
                  disabled={!input.trim()}
                  className='px-4 py-3 rounded-xl bg-gradient-to-r from-blue-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-lg'>
                  <Send className='w-5 h-5' />
                  <span className='hidden sm:inline'>发送</span>
                </button>
              )}
            </div>
            <p className='text-xs text-gray-400 dark:text-gray-500 mt-2 text-center'>Copyright @2026.</p>
          </div>
        </div>
      </main>
    </div>
  );
}
