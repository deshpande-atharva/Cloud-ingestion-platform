const request = require("supertest");
const app = require("../server");
const initDatabase = require("../config/config");
const { Sequelize } = require("sequelize");

let server;
let port = 2045;
jest.mock("aws-sdk", () => {
  return {
    S3: jest.fn(() => ({
      getSignedUrl: jest.fn(() => "https://mocked-s3-url.com"),
    })),
  };
});

// jest.mock("node-statsd", () => {
//   return {
//     StatsD: jest.fn().mockImplementation(() => ({
//       increment: jest.fn(), // Mocking increment method
//       timing: jest.fn(), // Mocking timing method
//     })),
//   };
// });
jest.mock("node-statsd", () => {
  return jest.fn().mockImplementation(() => ({
    increment: jest.fn(),
    timing: jest.fn(),
  }));
});

beforeAll(async () => {
  server = app.listen(port);
  console.log("Initializing database");
  await initDatabase();
});

afterAll((done) => {
  server.close(done);
});

describe("Health Check Endpoint (/healthz)", () => {
  test("GET /healthz should return 200 OK and no body", async () => {
    const response = await request(app).get("/healthz");
    expect(response.status).toBe(200);
    expect(response.text).toBe(""); // Ensuring no response body
  });

  test("GET /healthz with body should return 400 Bad Request", async () => {
    const response = await request(app).get("/healthz").send({ key: "value" }); // Sending a body

    expect(response.status).toBe(400);
    expect(response.text).toBe(""); // Ensuring no response body
  });

  test("POST /healthz should return 405 Method Not Allowed", async () => {
    const response = await request(app).post("/healthz");
    expect(response.status).toBe(405);
    expect(response.text).toBe(""); // Ensuring no response body
  });

  test("PUT /healthz should return 405 Method Not Allowed", async () => {
    const response = await request(app).put("/healthz");
    expect(response.status).toBe(405);
    expect(response.text).toBe(""); // Ensuring no response body
  });

  test("DELETE /healthz should return 405 Method Not Allowed", async () => {
    const response = await request(app).delete("/healthz");
    expect(response.status).toBe(405);
    expect(response.text).toBe(""); // Ensuring no response body
  });
});
