import "dotenv/config";
import express, {
    type NextFunction,
    type Request,
    type Response,
} from "express";
import { requestTempStore } from "./middleware/index.js";
import V1Route from "./routes/index.js";
import cors from "cors";
import { logger, sendResponse } from "./utilites/index.js";
import { HandleServerError, ErrorType } from "./constants/errors.js";

const app = express();
const PORT = process.env.PORT;

app.use(
    cors({
        origin: ["https://legacywealth.com.ng", "http://localhost:5173"],
        credentials: true,
    }),
);

app.use(express.json());
app.use(requestTempStore());

app.get("/", (_: Request, res: Response) => {
    res.send("Welcome to Legacy wealth api backend");
});

app.get("/health", (_: Request, res: Response) => {
    res.status(200).json({
        success: true,
        message: "Server health Ok!",
        data: new Date(),
    });
});

app.use("/api", V1Route);

app.use((err: Error, _: Request, res: Response, _next: NextFunction) => {
    let { statusCode, message, errorCode } = HandleServerError(
        ErrorType.BackendError,
    );
    console.error("Request Error\n\n", err);
    logger.error("Request Error\n\n", { error: err });
    res.status(statusCode).json(
        sendResponse(false, message, undefined, errorCode),
    );
    return;
});

process.on("unhandledRejection", (reason) => {
    console.error("unhandledRejection", reason);
    logger.error("UnhandledRejection", { error: reason });
});

app.listen(PORT, () => {
    console.log(`Server running on port:${PORT}`);
});
