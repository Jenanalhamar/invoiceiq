import express, { type ErrorRequestHandler, type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(cors());
app.use(express.json({ limit: "13mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

const bodyParserErrors: ErrorRequestHandler = (error, request, response, next) => {
  const parserError = error as { type?: string };
  if (parserError.type === "entity.too.large") {
    request.log?.warn("Rejected an oversized API request body");
    response.status(413).json({
      code: "REQUEST_TOO_LARGE",
      error: "This upload is too large. Invoice documents must be 8 MB or smaller.",
    });
    return;
  }
  if (parserError.type === "entity.parse.failed") {
    response.status(400).json({
      code: "INVALID_REQUEST",
      error: "The request body is not valid JSON.",
    });
    return;
  }
  next(error);
};

app.use(bodyParserErrors);

export default app;
