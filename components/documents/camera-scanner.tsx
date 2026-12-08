'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Camera, X, Upload, Scan, CheckCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import toast from 'react-hot-toast';

interface CameraScannerProps {
  onCapture: (file: File) => void;
  onClose: () => void;
}

export function CameraScanner({ onCapture, onClose }: CameraScannerProps) {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // Detect if device is mobile
    const checkMobile = () => {
      const userAgent = navigator.userAgent || navigator.vendor || (window as any).opera;
      const isMobileDevice = /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(userAgent.toLowerCase());
      const isSmallScreen = window.innerWidth < 768;
      setIsMobile(isMobileDevice || isSmallScreen);
    };
    checkMobile();
    window.addEventListener('resize', checkMobile);
    return () => window.removeEventListener('resize', checkMobile);
  }, []);

  useEffect(() => {
    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
    };
  }, [stream]);

  const startCamera = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        toast.error('Camera not supported in this browser. Use Choose File instead.');
        return;
      }

      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1920 },
          height: { ideal: 1080 },
        },
        audio: false,
      });

      setStream(mediaStream);
    } catch (error) {
      console.error('Camera access error:', error);
      toast.error('Camera access denied. Use Choose File to take a photo.');
    }
  }, []);

  useEffect(() => {
    if (!stream || !videoRef.current) return;
    videoRef.current.srcObject = stream;
    void videoRef.current.play().catch((error) => {
      console.error('Video play error:', error);
    });
  }, [stream]);

  useEffect(() => {
    if (!isMobile || stream || capturedImage) return;
    void startCamera();
  }, [isMobile, stream, capturedImage, startCamera]);

  const stopCamera = () => {
    if (stream) {
      stream.getTracks().forEach(track => track.stop());
      setStream(null);
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current || !canvasRef.current) return;

    const video = videoRef.current;
    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');

    if (!context) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    context.drawImage(video, 0, 0);

    canvas.toBlob((blob) => {
      if (blob) {
        const imageUrl = URL.createObjectURL(blob);
        setCapturedImage(imageUrl);
        stopCamera();
      }
    }, 'image/jpeg', 0.9);
  };

  const processImage = async () => {
    if (!capturedImage || !canvasRef.current) return;

    setIsScanning(true);
    try {
      // Convert image to File
      const response = await fetch(capturedImage);
      const blob = await response.blob();
      const file = new File([blob], `scan-${Date.now()}.jpg`, { type: 'image/jpeg' });

      // Process with AI (this will happen in the upload handler)
      onCapture(file);
      toast.success('Document captured! Processing...');
      onClose();
    } catch (error) {
      console.error('Image processing error:', error);
      toast.error('Failed to process image');
    } finally {
      setIsScanning(false);
    }
  };

  const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      // Check if it's an image
      if (file.type.startsWith('image/')) {
        const reader = new FileReader();
        reader.onload = (e) => {
          setCapturedImage(e.target?.result as string);
        };
        reader.readAsDataURL(file);
      } else {
        // Direct upload for non-images
        onCapture(file);
        onClose();
      }
    }
    // Reset input so same file can be selected again
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleChooseFile = (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    // Small delay to ensure DOM is ready
    setTimeout(() => {
      if (fileInputRef.current) {
        fileInputRef.current.click();
      } else {
        console.error('File input ref not available');
        toast.error('File input not available. Please try again.');
      }
    }, 0);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white dark:bg-gray-800 rounded-t-2xl sm:rounded-lg shadow-xl max-w-2xl w-full max-h-[94dvh] overflow-auto safe-area-padding">
        <div className="p-4 border-b flex items-center justify-between sticky top-0 bg-white dark:bg-gray-800 z-10">
          <div>
            <h2 className="text-lg sm:text-xl font-semibold">Beleg fotografieren</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              Handy-Kamera · Arbeitnehmer &amp; Vermieter · Hilfsmittel
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 min-h-11 min-w-11 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
            aria-label="Schließen"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-4 pb-8">
          {!stream && !capturedImage && (
            <div className="space-y-4">
              <p className="text-sm text-gray-600 dark:text-gray-300">
                Foto ist oft besser als PDF-Scan. Speichern Sie den Beleg; Text-OCR
                ist best effort (Server kann OCR abschalten).
              </p>
              <div className="flex flex-col sm:flex-row gap-3">
                <Button
                  onClick={startCamera}
                  className="flex-1 min-h-12"
                  leftIcon={<Camera className="w-5 h-5" />}
                >
                  Kamera öffnen
                </Button>
                <Button
                  onClick={handleChooseFile}
                  variant="outline"
                  className="flex-1 min-h-12"
                  leftIcon={<Upload className="w-5 h-5" />}
                >
                  Foto / Datei wählen
                </Button>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
                capture="environment"
                multiple={false}
              />
            </div>
          )}

          {stream && !capturedImage && (
            <div className="space-y-4">
              <div className="relative bg-black rounded-lg overflow-hidden aspect-[3/4] sm:aspect-auto max-h-[60dvh]">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover"
                />
                <canvas ref={canvasRef} className="hidden" />
              </div>
              <div className="flex gap-2">
                <Button
                  onClick={capturePhoto}
                  className="flex-1 min-h-12"
                  leftIcon={<Camera className="w-5 h-5" />}
                >
                  Aufnehmen
                </Button>
                <Button
                  onClick={stopCamera}
                  variant="outline"
                  className="min-h-12"
                >
                  Abbrechen
                </Button>
              </div>
            </div>
          )}

          {capturedImage && (
            <div className="space-y-4">
              <div className="relative bg-gray-100 dark:bg-gray-700 rounded-lg overflow-hidden">
                <img
                  src={capturedImage}
                  alt="Aufgenommener Beleg"
                  className="w-full h-auto max-h-[55dvh] object-contain"
                />
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <Button
                  onClick={processImage}
                  className="flex-1 min-h-12"
                  disabled={isScanning}
                  leftIcon={isScanning ? <Scan className="w-5 h-5 animate-spin" /> : <CheckCircle className="w-5 h-5" />}
                >
                  {isScanning ? 'Wird verarbeitet…' : 'Hochladen & prüfen'}
                </Button>
                <Button
                  onClick={() => {
                    setCapturedImage(null);
                    if (stream) {
                      stopCamera();
                    }
                  }}
                  variant="outline"
                  className="min-h-12"
                >
                  Neu aufnehmen
                </Button>
                <Button
                  onClick={handleChooseFile}
                  variant="outline"
                  className="min-h-12"
                  leftIcon={<Upload className="w-4 h-4" />}
                >
                  Andere Datei
                </Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

