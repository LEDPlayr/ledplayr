use axum::{extract, Json};

use crate::{
    db,
    models::*,
    state::State,
    web::{
        error::{ok, APIError, Found, Reply},
        AppState,
    },
};

/// List schedules
///
/// List the name of all schedules
#[utoipa::path(
    get,
    path = "/api/schedules",
    responses(
        (status = 200, description = "List of available schedules", body = [Schedule]),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Schedules"
)]
pub async fn list_schedules(extract::State(state): AppState) -> Reply<Vec<Schedule>> {
    let schedules = db::get_schedules(&mut state.lock().db_conn)?;
    Ok(Json(
        schedules
            .into_iter()
            .filter_map(|s| s.try_into().ok())
            .collect(),
    ))
}

/// Get a schedule
///
/// Read back a schedule
#[utoipa::path(
    get,
    path = "/api/schedule/{schedule}",
    params(
        ("schedule" = String, Path, description = "The name of the schedule")
    ),
    responses(
        (status = 200, description = "The requested schedule", body = Schedule),
        (status = 404, description = "The schedule wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Schedules"
)]
pub async fn get_schedule(
    extract::State(state): AppState,
    extract::Path(schedule): extract::Path<String>,
) -> Reply<Schedule> {
    let schedule = db::get_schedule(&mut state.lock().db_conn, &schedule)?.found("Schedule")?;
    Ok(Json(schedule.try_into().map_err(APIError::BadRequest)?))
}

/// New schedule
///
/// Create a new schedule. A name that's taken is refused, where PUT replaces it.
#[utoipa::path(
    post,
    path = "/api/schedule",
    request_body(content = Schedule),
    responses(
        (status = 201, description = "The schedule was created", body = Status),
        (status = 422, description = "Incomplete schedule supplied", body = Status),
        (status = 409, description = "There's already a schedule with that name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Schedules"
)]
pub async fn new_schedule(
    extract::State(state): AppState,
    Json(schedule): Json<Schedule>,
) -> Reply<Status> {
    create_schedule(&mut state.lock(), schedule)
}

/// Update a schedule
///
/// Replace the schedule called `schedule` with the one given, which can rename it.
/// One that isn't there is created, unless it's being renamed.
#[utoipa::path(
    put,
    path = "/api/schedule/{schedule}",
    params(
        ("schedule" = String, Path, description = "The name of the schedule")
    ),
    request_body(content = Schedule),
    responses(
        (status = 200, description = "The requested schedule was updated", body = Status),
        (status = 400, description = "Incomplete schedule supplied", body = Status),
        (status = 404, description = "The schedule being renamed wasn't found", body = Status),
        (status = 409, description = "Another schedule has the new name", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Schedules"
)]
pub async fn update_schedule(
    extract::State(state): AppState,
    extract::Path(name): extract::Path<String>,
    Json(schedule): Json<Schedule>,
) -> Reply<Status> {
    if schedule.name.is_empty() {
        return Err(APIError::BadRequest("Name cannot be empty".into()));
    }
    let schedule = db::models::NewSchedule::try_from(schedule).map_err(APIError::BadRequest)?;
    match db::put_schedule(&mut state.lock().db_conn, &name, schedule) {
        Ok(Some(())) => ok(),
        Ok(None) => Err(APIError::NotFound(format!("Schedule '{name}'"))),
        Err(e) if e.is::<db::NameTaken>() => Err(APIError::Conflict(e.to_string())),
        Err(e) => Err(e.into()),
    }
}

/// Delete a schedule
///
/// Delete the given schedule
#[utoipa::path(
    delete,
    path = "/api/schedule/{schedule}",
    params(
        ("schedule" = String, Path, description = "The name of the schedule")
    ),
    responses(
        (status = 200, description = "The requested schedule was deleted", body = Status),
        (status = 404, description = "The schedule wasn't found", body = Status),
        (status = 500, description = "Something went wrong", body = Status)
    ),
    tag = "Schedules"
)]
pub async fn del_schedule(
    extract::State(state): AppState,
    extract::Path(schedule): extract::Path<String>,
) -> Reply<Status> {
    db::del_schedule(&mut state.lock().db_conn, &schedule)?.found("Schedule")?;
    ok()
}

fn create_schedule(state: &mut State, schedule: Schedule) -> Reply<Status> {
    if schedule.name.is_empty() {
        return Err(APIError::BadRequest("Name cannot be empty".into()));
    }
    if db::get_schedule(&mut state.db_conn, &schedule.name)?.is_some() {
        return Err(APIError::Conflict(format!(
            "There's already a schedule called {}",
            schedule.name
        )));
    }
    let schedule = db::models::NewSchedule::try_from(schedule).map_err(APIError::BadRequest)?;
    db::new_schedule(&mut state.db_conn, schedule)?;
    ok()
}
