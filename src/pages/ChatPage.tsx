import { useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { ChatWindow } from '@/src/components/chat/ChatWindow';
import { useChatStore } from '@/src/stores/chatStore';

export function ChatPage() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const conversations = useChatStore((s) => s.conversations);
  const activeConversationId = useChatStore((s) => s.activeConversationId);
  const setActiveConversation = useChatStore((s) => s.setActiveConversation);

  useEffect(() => {
    if (!conversationId) return;
    const exists = conversations.some((c) => c.id === conversationId);
    if (exists && activeConversationId !== conversationId) {
      setActiveConversation(conversationId);
    }
  }, [conversationId, conversations, activeConversationId, setActiveConversation]);

  return <ChatWindow />;
}
