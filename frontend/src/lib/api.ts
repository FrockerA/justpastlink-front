import axios, { type AxiosError, type AxiosInstance } from 'axios';
import type {
  User,
  Video,
  VideoUploadResponse,
  ProcessingStatusResponse,
  ProcessingDiagnosticsResponse,
  ProcessingJob,
  Transcript,
  Lecture,
  LectureAskRequest,
  LectureAskResponse,
  LibrarySearchResult,
  QuizApiResponse,
  QuizResponse,
  LoginRequest,
  EmailUpdateRequest,
  PasswordUpdateRequest,
  RegisterRequest,
  UserUpdateRequest,
  AuthResponse,
  ApiError,
  Catalog,
} from '@/types';

// Accept either a backend origin or an explicit /api URL in existing env files.
const configuredApiUrl = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
const apiBaseUrl = configuredApiUrl.endsWith('/api') ? configuredApiUrl : `${configuredApiUrl}/api`;

// Create axios instance
const apiClient: AxiosInstance = axios.create({
  // Default to same-origin requests (works when FastAPI serves the built frontend).
  // In dev, Vite's `server.proxy` forwards these to the backend.
  baseURL: apiBaseUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000,
});

export function getApiErrorDetail(error: unknown, fallback: string): string {
  if (axios.isAxiosError<ApiError>(error)) {
    return error.response?.data?.detail || error.message || fallback;
  }

  return fallback;
}

export function isApiErrorStatus(error: unknown, statusCode: number): boolean {
  return axios.isAxiosError<ApiError>(error) && error.response?.status === statusCode;
}

// Request interceptor to add auth token
apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('access_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response interceptor for error handling
apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiError>) => {
    if (error.response?.status === 401 && error.config?.url !== '/auth/login') {
      localStorage.removeItem('access_token');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// Auth API
export const authApi = {
  login: async (data: LoginRequest): Promise<AuthResponse> => {
    const formData = new URLSearchParams();
    formData.append('username', data.email);
    formData.append('password', data.password);

    const response = await apiClient.post<AuthResponse>('/auth/login', formData, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    return response.data;
  },

  register: async (data: RegisterRequest): Promise<AuthResponse> => {
    const response = await apiClient.post<AuthResponse>('/auth/register', data);
    return response.data;
  },

  getCurrentUser: async (): Promise<User> => {
    const response = await apiClient.get<User>('/auth/me');
    return response.data;
  },

  updateCurrentUser: async (data: UserUpdateRequest): Promise<User> => {
    const response = await apiClient.patch<User>('/auth/me', data);
    return response.data;
  },

  updateEmail: async (data: EmailUpdateRequest): Promise<User> => {
    const response = await apiClient.patch<User>('/auth/me/email', data);
    return response.data;
  },

  updatePassword: async (data: PasswordUpdateRequest): Promise<void> => {
    await apiClient.patch('/auth/me/password', data);
  },

  logout: (): void => {
    localStorage.removeItem('access_token');
  },
};

// Videos API
export const videosApi = {
  uploadVideo: async (file: File, onProgress?: (progress: number) => void): Promise<VideoUploadResponse> => {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post<VideoUploadResponse>('/videos/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const progress = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(progress);
        }
      },
    });
    return response.data;
  },

  uploadYoutubeVideo: async (youtubeUrl: string): Promise<VideoUploadResponse> => {
    const formData = new FormData();
    formData.append('youtube_url', youtubeUrl);

    const response = await apiClient.post<VideoUploadResponse>('/videos/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 0,
    });
    return response.data;
  },

  getVideos: async (): Promise<Video[]> => {
    const response = await apiClient.get<Video[]>('/videos/');
    if (!Array.isArray(response.data)) {
      throw new Error('Invalid videos response from API');
    }
    return response.data;
  },

  getVideo: async (videoId: number): Promise<Video> => {
    const response = await apiClient.get<Video>(`/videos/${videoId}`);
    return response.data;
  },

  deleteVideo: async (videoId: number): Promise<void> => {
    await apiClient.delete(`/videos/${videoId}`);
  },
};

// Processing API
export const processingApi = {
  getStatus: async (videoId: number): Promise<ProcessingStatusResponse> => {
    const response = await apiClient.get<ProcessingStatusResponse>(`/processing/${videoId}/status`);
    return response.data;
  },

  getDiagnostics: async (videoId: number): Promise<ProcessingDiagnosticsResponse> => {
    const response = await apiClient.get<ProcessingDiagnosticsResponse>(`/processing/${videoId}/diagnostics`);
    return response.data;
  },

  startProcessing: async (videoId: number): Promise<ProcessingJob> => {
    const response = await apiClient.post<ProcessingJob>(`/processing/${videoId}/start`);
    return response.data;
  },
};

// Transcripts API
export const transcriptsApi = {
  getTranscript: async (videoId: number): Promise<Transcript> => {
    const response = await apiClient.get<Transcript>(`/transcripts/${videoId}`);
    return response.data;
  },
};

// Lectures API
const LECTURE_ASK_TIMEOUT_MS = 120000;

export const lecturesApi = {
  getLecture: async (videoId: number): Promise<Lecture> => {
    const response = await apiClient.get<Lecture>(`/lectures/${videoId}`);
    return response.data;
  },

  updateLecture: async (videoId: number, data: Partial<Lecture>): Promise<Lecture> => {
    const response = await apiClient.put<Lecture>(`/lectures/${videoId}`, data);
    return response.data;
  },

  askLecture: async (videoId: number, question: string): Promise<LectureAskResponse> => {
    const payload: LectureAskRequest = { question };
    const response = await apiClient.post<LectureAskResponse>(`/lectures/${videoId}/ask`, payload, {
      timeout: LECTURE_ASK_TIMEOUT_MS,
    });
    return response.data;
  },
};

// Catalogs API
export const catalogsApi = {
  getCatalogs: async (): Promise<Catalog[]> => {
    const response = await apiClient.get<Catalog[]>('/catalogs/');
    if (!Array.isArray(response.data)) {
      throw new Error('Invalid catalogs response from API');
    }
    return response.data;
  },

  createCatalog: async (name: string): Promise<Catalog> => {
    const response = await apiClient.post<Catalog>('/catalogs/', { name });
    return response.data;
  },

  renameCatalog: async (catalogId: number, name: string): Promise<Catalog> => {
    const response = await apiClient.patch<Catalog>(`/catalogs/${catalogId}`, { name });
    return response.data;
  },

  deleteCatalog: async (catalogId: number): Promise<void> => {
    await apiClient.delete(`/catalogs/${catalogId}`);
  },

  addLecture: async (catalogId: number, videoId: number): Promise<Catalog> => {
    const response = await apiClient.post<Catalog>(
      `/catalogs/${catalogId}/lectures/${videoId}`
    );
    return response.data;
  },

  removeLecture: async (catalogId: number, videoId: number): Promise<Catalog> => {
    const response = await apiClient.delete<Catalog>(
      `/catalogs/${catalogId}/lectures/${videoId}`
    );
    return response.data;
  },
};

// Quiz API
export const quizApi = {
  getQuestionsByVideo: async (videoId: number): Promise<QuizResponse> => {
    const response = await apiClient.get<QuizApiResponse>(`/quiz/${videoId}`);

    let parsedQuestions = [];
    try {
      const maybeQuestions = JSON.parse(response.data.questions);
      parsedQuestions = Array.isArray(maybeQuestions) ? maybeQuestions : [];
    } catch {
      parsedQuestions = [];
    }

    return {
      ...response.data,
      questions: parsedQuestions,
    };
  },
};

// Search API
export const searchApi = {
  searchLibrary: async (query: string, limit = 30): Promise<LibrarySearchResult[]> => {
    const response = await apiClient.get<unknown>('/search', {
      params: { q: query, limit },
    });

    if (!Array.isArray(response.data)) {
      throw new Error('Invalid search response from API');
    }

    return response.data as LibrarySearchResult[];
  },
};

export default apiClient;
