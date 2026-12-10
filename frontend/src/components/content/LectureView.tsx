import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLecture } from '@/hooks/useLecture';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { extractDisplayText, extractRichTextHeadings, RichTextBlock } from '@/components/content/RichTextBlock';
import { getApiErrorDetail, lecturesApi } from '@/lib/api';
import type { LectureChatMessage } from '@/types';
import { 
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { 
  BookOpen, 
  RefreshCw, 
  Edit2, 
  Save, 
  X,
  FileText,
  ListChecks,
  Sparkles,
  MessageCircle,
  Send,
  Bot,
  UserRound,
  Quote,
  HelpCircle,
  Clock,
  ArrowUpRight,
  AlignLeft
} from 'lucide-react';

interface LectureViewProps {
  videoId: number;
  searchQuery?: string;
  searchSource?: string;
  searchField?: string;
}

const SUGGESTED_QUESTIONS = [
  'What are the main ideas in this lecture?',
  'Explain this lecture in simpler terms.',
  'Give me a practical example from the lecture.',
  'What should I remember for a test?',
  'Create 3 review questions from this lecture.',
];

const LECTURE_HEADING_PREFIX = 'lecture-heading';

function createChatMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function readingScrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

function normalizeSelectedText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 1200);
}

export function LectureView({
  videoId,
  searchQuery = '',
  searchSource = '',
  searchField = '',
}: LectureViewProps) {
  const { lecture, isLoading, error, fetchLecture, updateLecture } = useLecture(videoId);
  const lectureContentRef = useRef<HTMLElement | null>(null);
  const [readingElement, setReadingElement] = useState<HTMLElement | null>(null);
  const contentsNavRef = useRef<HTMLElement | null>(null);
  const setLectureContent = useCallback((node: HTMLElement | null) => {
    lectureContentRef.current = node;
    setReadingElement(node);
  }, []);
  const tabsRef = useRef<HTMLDivElement | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [editedTitle, setEditedTitle] = useState('');
  const [editedContent, setEditedContent] = useState('');
  const [editedSummary, setEditedSummary] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState(searchField === 'summary' ? 'summary' : 'content');
  const [chatMessages, setChatMessages] = useState<LectureChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [selectedLectureText, setSelectedLectureText] = useState('');
  const [readingProgress, setReadingProgress] = useState(0);
  const [activeHeadingId, setActiveHeadingId] = useState('');
  const summaryText = lecture?.summary?.trim() ?? '';
  const trimmedQuestion = question.trim();
  const trimmedSearchQuery = searchQuery.trim();
  const highlightSummary = searchSource === 'lecture' && searchField === 'summary';
  const highlightContent =
    searchSource === 'lecture' &&
    (searchField === 'content' || searchField === 'title' || !searchField);
  const summaryHighlightQuery = highlightSummary ? trimmedSearchQuery : '';
  const contentHighlightQuery = highlightContent ? trimmedSearchQuery : '';
  const lectureHeadings = useMemo(
    () => extractRichTextHeadings(lecture?.content, LECTURE_HEADING_PREFIX),
    [lecture?.content]
  );

  const wordCount = useMemo(() => extractDisplayText(lecture?.content ?? '').split(/\s+/).filter(Boolean).length, [lecture?.content]);
  const readingMinutes = Math.max(1, Math.ceil(wordCount / 200));
  const chapterCount = lectureHeadings.filter((heading) => heading.level <= 2).length;
  const summaryMinutes = Math.max(1, Math.ceil(summaryText.split(/\s+/).filter(Boolean).length / 200));

  const changeTab = (tab: string) => {
    setActiveTab(tab);
    requestAnimationFrame(() => tabsRef.current?.scrollIntoView({ block: 'start', behavior: readingScrollBehavior() }));
  };

  useEffect(() => {
    // Radix mounts tab content after the loading render. Bind to the actual
    // article node so a temporarily empty ref cannot disable tracking forever.
    if (activeTab !== 'content' || !readingElement) return;
    let frame = 0;
    let scrollRoot: HTMLElement | null = readingElement.parentElement;
    while (scrollRoot && !/(auto|scroll)/.test(getComputedStyle(scrollRoot).overflowY)) {
      scrollRoot = scrollRoot.parentElement;
    }
    const scrollTarget = scrollRoot ?? window;
    const headings = lectureHeadings.map((heading) => document.getElementById(heading.id)).filter((node): node is HTMLElement => node !== null);
    const updateReadingPosition = () => {
      const rect = readingElement.getBoundingClientRect();
      const viewportTop = scrollRoot?.getBoundingClientRect().top ?? 0;
      const viewportHeight = scrollRoot?.clientHeight ?? window.innerHeight;
      const readingLine = viewportTop + Math.min(160, viewportHeight * 0.25);
      const viewportBottom = viewportTop + viewportHeight;
      const distance = rect.height - (viewportBottom - readingLine);
      const progress = distance > 0 ? (readingLine - rect.top) / distance : (rect.top <= readingLine ? 1 : 0);
      const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100);
      setReadingProgress(percent);
      let current = headings[0]?.id ?? '';
      for (const heading of headings) {
        if (heading.getBoundingClientRect().top <= readingLine + 1) current = heading.id;
      }
      if (percent === 100) current = headings.at(-1)?.id ?? current;
      setActiveHeadingId(current);
    };
    const scheduleUpdate = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateReadingPosition);
    };
    const resizeObserver = new ResizeObserver(scheduleUpdate);
    resizeObserver.observe(readingElement);
    if (scrollRoot) resizeObserver.observe(scrollRoot);
    scheduleUpdate();
    scrollTarget.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      scrollTarget.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
    };
  }, [lectureHeadings, activeTab, readingElement]);

  useEffect(() => {
    const nav = contentsNavRef.current;
    const current = nav?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!nav || !current) return;
    const navRect = nav.getBoundingClientRect();
    const itemRect = current.getBoundingClientRect();
    // Move only the contents list, never scroll the reader's page as a side effect.
    if (nav.scrollHeight > nav.clientHeight) {
      if (itemRect.top < navRect.top) nav.scrollTop += itemRect.top - navRect.top - 4;
      else if (itemRect.bottom > navRect.bottom) nav.scrollTop += itemRect.bottom - navRect.bottom + 4;
    }
    if (nav.scrollWidth > nav.clientWidth) {
      if (itemRect.left < navRect.left) nav.scrollLeft += itemRect.left - navRect.left - 4;
      else if (itemRect.right > navRect.right) nav.scrollLeft += itemRect.right - navRect.right + 4;
    }
  }, [activeHeadingId, activeTab]);

  useEffect(() => {
    if (!trimmedSearchQuery || !lecture) return;
    const timeoutId = window.setTimeout(() => {
      const container = highlightSummary ? summaryRef.current : lectureContentRef.current;
      container?.querySelector<HTMLElement>('[data-search-hit="true"]')?.scrollIntoView({ block: 'center', behavior: readingScrollBehavior() });
    }, 150);
    return () => window.clearTimeout(timeoutId);
  }, [highlightSummary, lecture, trimmedSearchQuery, activeTab]);

  const handleEdit = () => {
    if (lecture) {
      setEditedTitle(lecture.title ?? "");
      setEditedContent(lecture.content);
      setEditedSummary(lecture.summary ?? "");
      setSaveError(null);
      setIsEditing(true);
    }
  };

  const handleSave = async () => {
    setSaveError(null);
    setIsSaving(true);
    try {
      await updateLecture({
        title: editedTitle,
        content: editedContent,
        summary: editedSummary,
      });
      setIsEditing(false);
    } catch (error) {
      setSaveError(getApiErrorDetail(error, 'Could not save the lecture. Please try again.'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    setIsEditing(false);
    setEditedTitle('');
    setEditedContent('');
    setEditedSummary('');
  };

  const submitQuestion = async (nextQuestion: string) => {
    const cleanQuestion = nextQuestion.trim();

    if (!cleanQuestion || isAsking) {
      return;
    }

    const userMessage: LectureChatMessage = {
      id: createChatMessageId('user'),
      role: 'user',
      content: cleanQuestion,
    };

    changeTab('ask');
    setChatMessages((messages) => [...messages, userMessage]);
    setAskError(null);
    setIsAsking(true);

    try {
      const response = await lecturesApi.askLecture(videoId, cleanQuestion);
      const assistantMessage: LectureChatMessage = {
        id: createChatMessageId('assistant'),
        role: 'assistant',
        content: response.answer,
        citations: response.citations,
      };

      setChatMessages((messages) => [...messages, assistantMessage]);
      setQuestion('');
    } catch (askError) {
      setAskError(getApiErrorDetail(askError, 'Could not get an answer. Please try again.'));
    } finally {
      setIsAsking(false);
    }
  };

  const handleAskSubmit = async () => {
    await submitQuestion(trimmedQuestion);
  };

  const handleSuggestedQuestion = async (suggestedQuestion: string) => {
    await submitQuestion(suggestedQuestion);
  };

  const updateSelectedLectureText = () => {
    const selection = window.getSelection();
    const container = lectureContentRef.current;

    if (!selection || !container || !selection.anchorNode || !selection.focusNode) {
      setSelectedLectureText('');
      return;
    }

    if (!container.contains(selection.anchorNode) || !container.contains(selection.focusNode)) {
      setSelectedLectureText('');
      return;
    }

    setSelectedLectureText(normalizeSelectedText(selection.toString()));
  };

  const handleExplainSelection = async () => {
    if (!selectedLectureText || isAsking) {
      return;
    }

    const selectionQuestion = (
      'I do not understand this part. Explain it more simply using only the lecture:\n\n'
      + `"${selectedLectureText}"`
    );

    window.getSelection()?.removeAllRanges();
    setSelectedLectureText('');
    await submitQuestion(selectionQuestion);
  };

  const handleHeadingClick = (headingId: string) => {
    document.getElementById(headingId)?.scrollIntoView({ block: 'start', behavior: readingScrollBehavior() });
    setActiveHeadingId(headingId);
  };

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <Skeleton className="h-6 w-1/4" />
          <Skeleton className="h-4 w-1/3" />
        </CardHeader>
        <CardContent>
          <Skeleton className="h-64 w-full" />
        </CardContent>
      </Card>
    );
  }

  if (error) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5" />
            Lecture
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Alert>
            <AlertDescription className="flex items-center justify-between">
              <span>{error}</span>
              <Button variant="outline" size="sm" onClick={fetchLecture}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Retry
              </Button>
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    );
  }

  if (!lecture) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BookOpen className="h-5 w-5" />
            Lecture
          </CardTitle>
          <CardDescription>
            Lecture is not available yet
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="text-center py-8 text-muted-foreground">
            <Sparkles className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>The lecture will be generated once transcription is complete</p>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="lecture-shell overflow-visible">
        <CardHeader className="lecture-cover">
          <div className="flex items-start justify-between gap-4">
            <div className="lecture-eyebrow"><span className="h-2 w-2 rounded-full bg-orange-500" /> YOUR LEARNING CHAPTER</div>
            <Button variant="ghost" size="sm" onClick={handleEdit} className="lecture-edit-button">
              <Edit2 className="h-3.5 w-3.5" /> Edit
            </Button>
          </div>
          <h1 className="lecture-title">{lecture.title || 'Untitled Lecture'}</h1>
          <CardDescription className="lecture-deck">Explore the ideas. Understand the details. Make them yours.</CardDescription>
          <div className="lecture-meta">
            <span><Clock className="h-3.5 w-3.5" /> {readingMinutes} min read</span>
            {chapterCount > 0 && <span><BookOpen className="h-3.5 w-3.5" /> {chapterCount} chapters</span>}
            <span><AlignLeft className="h-3.5 w-3.5" /> {wordCount.toLocaleString()} words</span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <Tabs value={activeTab} onValueChange={changeTab} className="w-full">
            <div ref={tabsRef} className="lecture-tabs-wrap">
              <TabsList className="lecture-tabs grid w-full grid-cols-3">
                <TabsTrigger value="content" className="gap-2"><BookOpen className="h-4 w-4" /> Full lecture</TabsTrigger>
                <TabsTrigger value="summary" className="gap-2"><FileText className="h-4 w-4" /> Study brief</TabsTrigger>
                <TabsTrigger value="ask" className="gap-2"><MessageCircle className="h-4 w-4" /> Ask a question</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="content" className="m-0">
              <div className={`lecture-reading-layout ${lectureHeadings.length ? 'has-contents' : ''}`}>
                {lectureHeadings.length > 0 && (
                  <aside className="lecture-contents">
                    <div className="lecture-contents-sticky">
                      <div className="mb-4 flex items-center justify-between gap-2">
                        <h3 className="lecture-eyebrow">ON THIS PAGE</h3>
                        <span className="lecture-reading-percent text-xs tabular-nums text-muted-foreground">{readingProgress}%</span>
                      </div>
                      <Progress value={readingProgress} aria-label="Reading progress" aria-valuenow={readingProgress} className="lecture-progress mb-2 h-1" />
                      <p className="lecture-reading-remaining mb-4 text-xs tabular-nums text-muted-foreground">{100 - readingProgress}% left to read</p>
                      <nav ref={contentsNavRef} aria-label="Lecture contents" className="lecture-contents-links">
                        {lectureHeadings.map((heading) => (
                          <button key={heading.id} type="button" onClick={() => handleHeadingClick(heading.id)}
                            aria-current={activeHeadingId === heading.id ? 'location' : undefined}
                            className={`lecture-contents-link ${heading.level > 2 ? 'is-subheading' : ''}`}>
                            <span aria-hidden="true" className="lecture-contents-number">{heading.chapter ? String(heading.chapter).padStart(2, '0') : '—'}</span>
                            <span>{heading.text}</span>
                          </button>
                        ))}
                      </nav>
                      {summaryText && <button type="button" className="lecture-brief-link" onClick={() => changeTab('summary')}>
                        <ListChecks className="h-4 w-4 shrink-0" /><span>Review the study brief<small>{summaryMinutes} min refresher</small></span><ArrowUpRight className="h-4 w-4 shrink-0" />
                      </button>}
                    </div>
                  </aside>
                )}
                <div className="min-w-0">
                  <article ref={setLectureContent} className="lecture-article" aria-label="Full lecture"
                    onKeyUp={updateSelectedLectureText} onMouseUp={updateSelectedLectureText}>
                    <RichTextBlock text={lecture.content} className="lecture-prose" headingIdPrefix={LECTURE_HEADING_PREFIX} highlightQuery={contentHighlightQuery} />
                    <div className="lecture-endnote"><span /> END OF CHAPTER <span /></div>
                    <div className="flex flex-wrap justify-between gap-3 border-t pt-5">
                      <Button variant="outline" onClick={() => changeTab('summary')}><FileText className="h-4 w-4" /> Review the study brief</Button>
                      <Button variant="ghost" onClick={() => changeTab('ask')}><MessageCircle className="h-4 w-4" /> Discuss this lecture <ArrowUpRight className="h-4 w-4" /></Button>
                    </div>
                  </article>
                </div>
              </div>
              {selectedLectureText && <div className="lecture-selection-toolbar">
                <span className="hidden min-w-0 truncate text-sm sm:block">{selectedLectureText}</span>
                <Button size="sm" onClick={handleExplainSelection} disabled={isAsking} className="shrink-0"><HelpCircle className="h-4 w-4" /> Explain this passage</Button>
                <Button variant="ghost" size="icon" aria-label="Dismiss selection" onClick={() => setSelectedLectureText('')}><X className="h-4 w-4" /></Button>
              </div>}
            </TabsContent>
            <TabsContent value="summary" className="m-0">
              <section ref={summaryRef} className="lecture-summary" aria-label="Study brief">
                <div className="lecture-summary-heading">
                  <div><p className="lecture-eyebrow">THE BIG PICTURE</p><h2>Your study brief</h2><p>The essential ideas, their connections, and what to take away.</p></div>
                  <span className="lecture-summary-time"><Clock className="h-4 w-4" /> {summaryMinutes} min read</span>
                </div>
                <RichTextBlock text={summaryText} emptyText="No study brief available yet" className="summary-prose" highlightQuery={summaryHighlightQuery} />
                <Button variant="outline" className="mt-8" onClick={() => changeTab('content')}><BookOpen className="h-4 w-4" /> Back to the full lecture</Button>
              </section>
            </TabsContent>
            <TabsContent value="ask" className="m-0 p-5 md:p-8">
              <div className="space-y-3">
                <ScrollArea className="h-[420px] w-full rounded-md border bg-background">
                  <div className="flex min-h-[420px] flex-col gap-3 p-4">
                    {chatMessages.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
                        <div className="space-y-2">
                          <MessageCircle className="mx-auto h-8 w-8 text-muted-foreground/70" />
                          <p className="text-sm text-muted-foreground">
                            Ask a question about this lecture
                          </p>
                        </div>
                        <div className="flex max-w-2xl flex-wrap justify-center gap-2">
                          {SUGGESTED_QUESTIONS.map((suggestedQuestion) => (
                            <Button
                              key={suggestedQuestion}
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => void handleSuggestedQuestion(suggestedQuestion)}
                              disabled={isAsking}
                              className="h-auto whitespace-normal text-left"
                            >
                              {suggestedQuestion}
                            </Button>
                          ))}
                        </div>
                      </div>
                    ) : (
                      chatMessages.map((message) => {
                        const isUser = message.role === 'user';

                        return (
                          <div
                            key={message.id}
                            className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                          >
                            <div
                              className={`max-w-[85%] rounded-md border px-4 py-3 text-sm leading-relaxed shadow-xs ${
                                isUser
                                  ? 'border-primary/30 bg-primary text-primary-foreground'
                                  : 'border-border bg-muted/30 text-foreground'
                              }`}
                            >
                              <div className="mb-2 flex items-center gap-2 text-xs font-medium opacity-80">
                                {isUser ? (
                                  <UserRound className="h-3.5 w-3.5" />
                                ) : (
                                  <Bot className="h-3.5 w-3.5" />
                                )}
                                {isUser ? 'You' : 'Assistant'}
                              </div>
                              <div className="whitespace-pre-wrap break-words">{message.content}</div>
                              {!isUser && message.citations && message.citations.length > 0 && (
                                <div className="mt-4 space-y-2 rounded-md border bg-background/80 px-3 py-3">
                                  <div className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                                    <Quote className="h-3.5 w-3.5" />
                                    From the lecture
                                  </div>
                                  <div className="space-y-2">
                                    {message.citations.map((citation, citationIndex) => (
                                      <blockquote
                                        key={`${message.id}-citation-${citationIndex}`}
                                        className="border-l-2 border-primary/50 pl-3 text-xs leading-relaxed text-muted-foreground"
                                      >
                                        {citation}
                                      </blockquote>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}

                    {isAsking && (
                      <div className="flex justify-start">
                        <div className="max-w-[85%] rounded-md border bg-muted/30 px-4 py-3 text-sm text-muted-foreground shadow-xs">
                          <div className="flex items-center gap-2">
                            <RefreshCw className="h-4 w-4 animate-spin" />
                            Thinking...
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </ScrollArea>

                {askError && (
                  <Alert variant="destructive">
                    <AlertDescription>{askError}</AlertDescription>
                  </Alert>
                )}

                <div className="flex flex-col gap-2 md:flex-row md:items-end">
                  <Textarea
                    value={question}
                    onChange={(e) => setQuestion(e.target.value)}
                    placeholder="Ask a question about this lecture"
                    className="min-h-[86px] md:min-h-[72px]"
                    disabled={isAsking}
                  />
                  <Button
                    type="button"
                    onClick={handleAskSubmit}
                    disabled={!trimmedQuestion || isAsking}
                    className="md:w-auto"
                  >
                    {isAsking ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Send className="h-4 w-4" />
                    )}
                    Send
                  </Button>
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      {/* Edit Dialog */}
      <Dialog open={isEditing} onOpenChange={setIsEditing}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Edit Lecture</DialogTitle>
            <DialogDescription>
              Make changes to the lecture content
            </DialogDescription>
          </DialogHeader>
          
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input
                id="title"
                value={editedTitle}
                onChange={(e) => setEditedTitle(e.target.value)}
                placeholder="Lecture title"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="content">Content</Label>
              <Textarea
                id="content"
                value={editedContent}
                onChange={(e) => setEditedContent(e.target.value)}
                placeholder="Lecture content"
                className="min-h-[200px]"
              />
            </div>
            
            <div className="space-y-2">
              <Label htmlFor="summary">Summary</Label>
              <Textarea
                id="summary"
                value={editedSummary}
                onChange={(e) => setEditedSummary(e.target.value)}
                placeholder="Lecture summary"
                className="min-h-[100px]"
              />
            </div>
          </div>
          
          {saveError && <Alert variant="destructive"><AlertDescription>{saveError}</AlertDescription></Alert>}
          <DialogFooter>
            <Button variant="outline" onClick={handleCancel}>
              <X className="h-4 w-4 mr-2" />
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={isSaving}>
              {isSaving ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4 mr-2" />
                  Save Changes
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
