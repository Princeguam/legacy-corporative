import express, { type Response, type Request } from "express";
import GoogleRoute from "./google/index.js";

const OAuthRoute = express.Router();

OAuthRoute.use("/google", GoogleRoute);

export default OAuthRoute;
