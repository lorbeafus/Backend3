import { Schema, model } from "mongoose";
import { DELIVERY_STATUS } from "../constants/index.js";

const deliverySchema = new Schema(
    {
        // Exclusivo de entregas reales; los mocks históricos no requieren migración.
        assignment_key: { type: String, unique: true, sparse: true, select: false },
        tracking_code: {
            type: String,
            required: [true, "El código de seguimiento es obligatorio"],
            unique: true,
            trim: true,
        },
        order: {
            type: Schema.Types.ObjectId,
            ref: "Order",
            required: [true, "El pedido asociado a la entrega es obligatorio"],
        },
        driver: {
            type: Schema.Types.ObjectId,
            ref: "User",
            default: null,
            validate: {
                validator: function (val) {
                    // Si el estado es IN_PROGRESS o COMPLETED, debe haber un repartidor asignado
                    if ([DELIVERY_STATUS.IN_PROGRESS, DELIVERY_STATUS.COMPLETED].includes(this.status)) {
                        return val !== null && val !== undefined;
                    }
                    return true;
                },
                message: "Una entrega en curso o completada debe tener un repartidor asignado",
            },
        },
        status: {
            type: String,
            enum: {
                values: Object.values(DELIVERY_STATUS),
                message: "Estado de entrega no válido",
            },
            default: DELIVERY_STATUS.ASSIGNED,
        },
        estimated_delivery_date: {
            type: Date,
            required: [true, "La fecha estimada de entrega es obligatoria"],
        },
        delivery_notes: {
            type: String,
            default: "",
            trim: true,
        },
        proofs: {
            type: [
                new Schema(
                    {
                        original_name: { type: String, required: true },
                        filename: { type: String, required: true },
                        path: { type: String, required: true },
                        mimetype: { type: String, required: true },
                        size: { type: Number, required: true },
                        type: { type: String, default: "delivery_proof" },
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

deliverySchema.index({ order: 1 });
deliverySchema.index({ driver: 1, createdAt: -1 });
deliverySchema.index({ status: 1 });
deliverySchema.index({ createdAt: -1, _id: -1 });

export const deliveryModel = model("Delivery", deliverySchema);
