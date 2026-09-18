// Parameters
motor_size = 1105;
prop_size = 2.5 * 25.4; // Propeller size (converted to mm)
camera_box = [19, 19, 19]; // Camera box dimensions
motor_holes = 4;           // Number of motor mounting holes
motor_hole_diam = 2;       // Diameter of motor mounting holes
motor_hole_spacing = 9;    // Spacing of motor mounting holes
board_size = [35, 35, 25]; // Center frame dimensions
t = 2;                     // Frame thickness
prop_angle=30;
x_non_overlapping_space = (prop_size + t*2)/2 / cos(prop_angle);
// Motor position based on propeller clearance and board size
function motor_pos(i, j) = [
    

    
    i*max(x_non_overlapping_space,i*sqrt(pow(prop_size / 2, 2) + pow(board_size[0] / 2, 2))),
    j*sqrt(pow(prop_size / 2, 2) + pow(board_size[1] / 2, 2)),
    board_size.z/2
];

// Function to calculate translation from top corner to motor
function top_corner_to_motor(i, j) = [
    i * (motor_pos[0] - board_size[0] / 2),
    j * (motor_pos[1] - board_size[1] / 2),
    board_size[2] - 3
];

// Function to calculate translation from bottom corner to the edge of the blade
function bottom_corner_to_edge_of_blade(i, j) = [
    i * (board_size[0] / 2 + prop_size / 2),
    j * (board_size[1] / 2 + prop_size / 2),
    -board_size[2] / 2
];

// Function to calculate translation from the edge of the blade upward
function edge_of_blade_upward(i, j) = [
    i * motor_pos[0],
    j * motor_pos[1],
    board_size[2]
];

// Function to calculate translation from blade edge to motor position
function edge_to_motor() = [
    motor_pos[0],
    motor_pos[1],
    board_size[2] - 3
];
// Loop through each motor location
   module motor_holes(height=20) {
       for(i = [1:motor_holes]){
       rotate([0, 0, 5+90*i])
           translate([motor_hole_spacing/2, 0, 0])
            cylinder(d=motor_hole_diam, h=height, center=true);
           }
       
       }
       rotate([0, prop_angle-prop_angle, 0]){
difference(){
    union(){
        //hull()
    for (i = [-1, 1]) {
        
        for (j = [-1, 1]) {
            // Add the primary motor mount base
           
               translate(motor_pos(i, j))
             rotate([0, prop_angle, 0]){
                 
                difference(){     
            cylinder(d =prop_size+t*2 , h = 8, center=true);
                           cylinder(d =prop_size+t , h = 9, center=true);
                }
             for (j = [0:7]){
                 rotate([0, 0, 360/8*j])
                hull(){
                 translate([0, 0, -10*i])
                 cylinder(d=t, h=t, center=true);  
                 translate([(prop_size+t*2)/2, 0, -4*i])
                 cylinder(d=t, h=t, center=true);  
                
                }  
             }    
     
                 
             translate([0, 0, -10*i])
                 cylinder(d=motor_hole_spacing+t+motor_hole_diam, h=t*2, center=true);
             }
             h=t;
             hull(){
            translate(motor_pos(-1, 1))
                rotate([0, prop_angle, 0])
                cylinder(d=t, h=h);
                  //rotate([0, 0, 45])
                 translate([board_size.x/2, board_size.y/2, 0])
                
                
                  rotate([0, prop_angle, 0])
                 cylinder(d=t, h=h);
             }
             
             
            /*
            hull(){
                translate([25, 0, i<1?30:8])
                cylinder(d=5, h=3);
            
                   translate(motor_pos(i, j))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10*i])
                 #cylinder(d=5, h=t*2, center=true);
             }
            }
            
              hull(){
                translate([-20, 0, i<1?35:8])
                cylinder(d=5, h=1);
            
                       translate(motor_pos(i, j))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10*i])
                 #cylinder(d=5, h=t*2, center=true);
             }
            }
            */
        }
    }
    
    hull(){
                       translate(motor_pos(-1, -1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10*-1])
                 #cylinder(d=3, h=t*2, center=true); 
    }
    
                           translate(motor_pos(1, -1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10])
                 #cylinder(d=3, h=t*2, center=true); 
    }
}

    hull(){
                       translate(motor_pos(1, 1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10])
                 #cylinder(d=3, h=t*2, center=true); 
    }
    
                           translate(motor_pos(-1, 1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, -10*-1])
                 #cylinder(d=3, h=t*2, center=true); 
    }
}

    hull(){
                translate(motor_pos(-1, -1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, 0])
                 #cylinder(d=3, h=t*2, center=true); 
    }
    
                       translate(motor_pos(-1, 1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, 0])
                 #cylinder(d=3, h=t*2, center=true); 
    }
}

    hull(){
                translate(motor_pos(1, -1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, 0])
                 #cylinder(d=3, h=t*2, center=true); 
    }
    
                       translate(motor_pos(1, 1))
             rotate([0, prop_angle, 0]){
             translate([0, 0, 0])
                 cylinder(d=3, h=t*2, center=true); 
    }
}
    // Main center frame for the flight controller board
translate([0, 0, board_size[2] / 2+5])
rotate([0, prop_angle, 0])
rotate([0, 0, 45])
cube(board_size + [t, t, t], center = true);

//hull()

// Camera box placement
translate([sqrt(pow(board_size.x/2,2)+pow(board_size.x/2,2))+camera_box.x/2, 0, board_size[2]]){
rotate([0, 0, 0])
// main camera
cube(camera_box + [t, t, t], center = true);
translate([0, 20, 20])
    cube(camera_box + [t, t, t], center = true);
}

}
 
    #for (i = [-1, 1]) {
        for (j = [-1, 1]) {
            // Add the primary motor mount base
            translate(motor_pos(i, j))
              rotate([0, prop_angle, 0]){
               motor_holes(30);
                  translate([0,0,i*t])
            cylinder(d =prop_size+t , h = 9, center=true);
                  
              }
        }
    }
    
        // Main center frame for the flight controller board
translate([0, 0, board_size[2] / 2+5])
rotate([0, prop_angle, 0])
rotate([0, 0, 45])
#cube(board_size + [0, 0, t], center = true);
}
}

