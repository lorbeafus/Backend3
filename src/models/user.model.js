import { Schema, model } from "mongoose";
import { USER_ROLES } from "../constants/index.js";

const userSchema = new Schema(
    {
        first_name: {
            type: String,
            required: [true, "El nombre es obligatorio"],
            trim: true,
        },
        last_name: {
            type: String,
            required: [true, "El apellido es obligatorio"],
            trim: true,
        },
        email: {
            type: String,
            required: [true, "El email es obligatorio"],
            unique: true,
            lowercase: true,
            trim: true,
        },
        password: {
            type: String,
            required: [true, "La contraseña es obligatoria"],
        },
        role: {
            type: String,
            enum: {
                values: Object.values(USER_ROLES),
                message: "Rol de usuario no válido",
            },
            default: USER_ROLES.USER,
        },
        documents: {
            type: [
                new Schema(
                    {
                        original_name: { type: String, required: true },
                        filename: { type: String, required: true },
                        path: { type: String, required: true },
                        mimetype: { type: String, required: true },
                        size: { type: Number, required: true },
                        type: { type: String, required: true },
                        uploaded_at: { type: Date, default: Date.now },
                    },
                    { _id: true }
                ),
            ],
            default: [],
        },
    },
    {
        timestamps: true,
    }
);

userSchema.index({ createdAt: -1, _id: -1 });
userSchema.index({ role: 1 });

export const userModel = model("User", userSchema);
