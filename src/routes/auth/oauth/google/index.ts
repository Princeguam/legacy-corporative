import express, { type Response, type Request } from "express";
import asyncHandler from "express-async-handler";
import {
    oauth2Client,
    prismaClient,
    sendEmail,
} from "../../../../utilites/index.js";

const GoogleRoute = express.Router();

GoogleRoute.get(
    "/redirect",
    asyncHandler(async (req: Request, res: Response) => {
        let code = String(req.query.code);

        const { tokens } = await oauth2Client.getToken(code);

        sendEmail(
            "okogbulegoodluck@gmail.com",
            "Token's  for your the google calendar api",
            `${tokens}`,
        );

        res.send("Connected");
    }),
);

GoogleRoute.get(
    "/",
    asyncHandler(async (_: Request, res: Response) => {
        let url = oauth2Client.generateAuthUrl({
            access_type: "offline",
            scope: "https://www.googleapis.com/auth/calendar",
            prompt: "consent",
        });

        res.redirect(url);
    }),
);

export default GoogleRoute;
