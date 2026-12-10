import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { MainLayout } from '@/components/layout/MainLayout';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { LectureView } from '@/components/content/LectureView';
import { QuizView } from '@/components/content/QuizView';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { getApiErrorDetail, processingApi } from '@/lib/api';

export function VideoResultPage() {
  const { videoId } = useParams<{ videoId: string }>();
  const navigate = useNavigate();
  const parsedVideoId = Number(videoId);
  const validId = Number.isInteger(parsedVideoId) && parsedVideoId > 0;
  const [result, setResult] = useState({ videoId: 0, status: 'loading', lectureReady: false, quizReady: false, error: '' });

  useEffect(() => {
    if (!validId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const status = await processingApi.getStatus(parsedVideoId);
        if (cancelled) return;
        const failed = ['failed', 'error'].includes(status.video_status);
        setResult({ videoId: parsedVideoId, status: status.video_status, lectureReady: status.lecture_ready,
          quizReady: status.quiz_ready, error: failed ? 'Video processing failed. Available materials are shown below.' : '' });
        if (!failed && !(status.lecture_ready && status.quiz_ready)) timer = setTimeout(load, 3000);
      } catch (error) {
        if (!cancelled) setResult({ videoId: parsedVideoId, status: 'error', lectureReady: false, quizReady: false,
          error: getApiErrorDetail(error, 'Failed to load result') });
      }
    };
    void load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [validId, parsedVideoId]);

  const current = result.videoId === parsedVideoId ? result : null;
  const error = !validId ? 'Invalid video id' : current?.error;
  return <MainLayout>
    <div className="space-y-6">
      <Button variant="ghost" className="-ml-4" onClick={() => navigate('/videos')}><ArrowLeft className="h-4 w-4 mr-2" /> Back to videos</Button>
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {!error && !(current?.lectureReady && current?.quizReady) && <Card><CardHeader>
        <CardTitle className="flex items-center gap-2"><Loader2 className="h-5 w-5 animate-spin" /> {current?.lectureReady ? 'Your quiz is being prepared…' : 'Your learning materials are being prepared…'}</CardTitle>
        <CardDescription>Current status: {current?.status ?? 'loading'}</CardDescription>
      </CardHeader></Card>}
      {current?.lectureReady && <LectureView key={parsedVideoId} videoId={parsedVideoId} />}
      {current?.quizReady && <QuizView key={parsedVideoId} videoId={parsedVideoId} />}
    </div>
  </MainLayout>;
}
