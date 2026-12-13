export function message(type: string) {
  switch (type) {
    case "appointment.created": return ["Yêu cầu đặt lịch đã được ghi nhận", "Phòng khám sẽ xác nhận lịch hẹn của bạn."];
    case "appointment.confirmed": return ["Lịch hẹn đã được xác nhận", "Vui lòng đến phòng khám đúng giờ."];
    case "appointment.rescheduled": return ["Lịch hẹn đã được đổi", "Vui lòng xem thời gian khám mới."];
    case "appointment.cancelled": return ["Lịch hẹn đã được hủy", "Lịch hẹn của bạn không còn hiệu lực."];
    case "appointment.checked_in": return ["Đã check-in", "Vui lòng chờ bác sĩ gọi khám."];
    case "appointment.reminder": return ["Nhắc lịch khám", "Bạn có lịch khám sắp tới."];
    default: return ["Kết quả khám đã được cập nhật", "Bạn có thể xem kết quả trong lịch sử khám."];
  }
}
