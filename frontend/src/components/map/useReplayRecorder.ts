import { useEffect, useRef, useState } from 'react';
import { download } from '../common/ExportModal';
import { msg } from '../common/ui';

// Only record the map canvas. No microphone, webcam or screen sharing permission is used.
export function useReplayRecorder(name: string, playing: boolean, onError: (message: string) => void) {
  const container = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder>();
  const [recording, setRecording] = useState(false);
  useEffect(
    () => () => {
      const r = recorder.current;
      if (r) {
        r.onstop = null;
        if (r.state !== 'inactive') r.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    },
    []
  );
  useEffect(() => {
    if (playing || !recording) return;
    const timer = setTimeout(() => {
      if (recorder.current?.state === 'recording') recorder.current.stop();
    }, 550);
    return () => clearTimeout(timer);
  }, [playing, recording]);
  function begin() {
    const canvas = container.current?.querySelector('canvas');
    if (
      !canvas?.captureStream ||
      typeof MediaRecorder === 'undefined' ||
      !MediaRecorder.isTypeSupported('video/webm')
    ) {
      onError('Map recording requires a WebGL browser with WebM recording support.');
      return false;
    }
    try {
      const r = new MediaRecorder(canvas.captureStream(24), { mimeType: 'video/webm' });
      recorder.current = r;
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
        setRecording(false);
        r.stream.getTracks().forEach((t) => t.stop());
        if (chunks.length) download(name + '.webm', new Blob(chunks), 'video/webm');
        else onError('No map frames were captured.');
      };
      r.start();
      setRecording(true);
      return true;
    } catch (e) {
      onError(msg(e));
      return false;
    }
  }
  return { begin, recording, container };
}
