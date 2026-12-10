import unittest

from fastapi.testclient import TestClient

from app.main import FRONTEND_DIST, app


class RoutingTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    @unittest.skipUnless(FRONTEND_DIST.exists(), "Build frontend before checking SPA routes")
    def test_video_pages_are_html_on_direct_navigation(self):
        for path in ("/videos", "/videos/1", "/videos/1/result"):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn("text/html", response.headers["content-type"])
                self.assertIn('<div id="root">', response.text)

    def test_protected_api_does_not_return_the_spa(self):
        response = self.client.get("/api/videos/")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.headers["content-type"], "application/json")

    def test_missing_api_route_is_json_404(self):
        response = self.client.get("/api/not-a-real-endpoint")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.headers["content-type"], "application/json")

    def test_openapi_login_uses_api_prefix(self):
        security = self.app_schema()["components"]["securitySchemes"]
        self.assertEqual(security["OAuth2PasswordBearer"]["flows"]["password"]["tokenUrl"], "/api/auth/login")

    def app_schema(self):
        return self.client.get("/openapi.json").json()
