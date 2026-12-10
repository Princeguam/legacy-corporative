import express, { type Response, type Request } from "express";
import LoginRoute from "./login.js";
import OAuthRoute from "./oauth/index.js";

const AuthRoute = express.Router();

AuthRoute.use("/login", LoginRoute);
AuthRoute.use("/oauth", OAuthRoute);

export default AuthRoute;
