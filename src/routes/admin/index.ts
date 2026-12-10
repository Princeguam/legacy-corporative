import express, { type Response, type Request } from "express";

import { userPermit, auth } from "../../middleware/index.js";
import AdminUserRoute from "./users/index.js";
import AdminTransactionRoute from "./transaction/index.js";
import AdminDashboard from "./dashboard.js";
import AdminFeedbackRoute from "./feedback/index.js";
import AdminBankAccountRoute from "./bankAccount/index.js";
import AdminDuesRoute from "./dues/index.js";
import AdminMeetingRoute from "./meeting/index.js";

const AdminRoute = express.Router();
AdminRoute.use(auth());
AdminRoute.use(userPermit());

AdminRoute.use("/user", AdminUserRoute);
AdminRoute.use("/transaction", AdminTransactionRoute);
AdminRoute.use("/dashboard", AdminDashboard);
AdminRoute.use("/feedback", AdminFeedbackRoute);
AdminRoute.use("/bank", AdminBankAccountRoute);
AdminRoute.use("/dues", AdminDuesRoute);
AdminRoute.use("/meeting", AdminMeetingRoute);

export default AdminRoute;
